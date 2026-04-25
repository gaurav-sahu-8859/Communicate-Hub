import type { Socket } from "socket.io-client";

export type CallState =
  | "idle"
  | "calling"
  | "ringing"
  | "connecting"
  | "connected"
  | "ended";

export type CallKind = "audio" | "video";

export interface CallSession {
  callId: string;
  peerUserId: string;
  isCaller: boolean;
  kind: CallKind;
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
];

interface CallManagerOptions {
  socket: Socket;
  onState: (state: CallState) => void;
  onLocalStream: (stream: MediaStream | null) => void;
  onRemoteStream: (stream: MediaStream | null) => void;
  onLocalVideoChange: (enabled: boolean) => void;
  onRemoteVideoChange: (enabled: boolean) => void;
  onIncoming: (session: CallSession) => void;
  onEnded: (reason?: string) => void;
}

export class CallManager {
  private socket: Socket;
  private pc: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private session: CallSession | null = null;
  private pendingIce: RTCIceCandidateInit[] = [];
  private remoteDescSet = false;
  private opts: CallManagerOptions;
  private negotiating = false;

  constructor(opts: CallManagerOptions) {
    this.opts = opts;
    this.socket = opts.socket;
    this.bindSocket();
  }

  getSession(): CallSession | null {
    return this.session;
  }

  private bindSocket() {
    this.socket.on(
      "call:invite",
      (e: { callId: string; fromUserId: string; kind?: CallKind }) => {
        if (this.session) {
          this.socket.emit("call:reject", {
            toUserId: e.fromUserId,
            callId: e.callId,
            reason: "busy",
          });
          return;
        }
        this.session = {
          callId: e.callId,
          peerUserId: e.fromUserId,
          isCaller: false,
          kind: e.kind === "video" ? "video" : "audio",
        };
        this.opts.onIncoming(this.session);
        this.opts.onState("ringing");
      },
    );

    this.socket.on(
      "call:accept",
      async (e: { callId: string; fromUserId: string }) => {
        if (!this.session || this.session.callId !== e.callId) return;
        if (!this.session.isCaller) return;
        this.opts.onState("connecting");
        await this.startPeer();
        await this.createAndSendOffer();
      },
    );

    this.socket.on(
      "call:reject",
      (e: { callId: string; fromUserId: string; reason?: string }) => {
        if (!this.session || this.session.callId !== e.callId) return;
        this.cleanup();
        this.opts.onState("ended");
        this.opts.onEnded(e.reason ?? "Call rejected");
      },
    );

    this.socket.on(
      "call:end",
      (e: { callId: string; fromUserId: string }) => {
        if (!this.session || this.session.callId !== e.callId) return;
        this.cleanup();
        this.opts.onState("ended");
        this.opts.onEnded("Call ended by peer");
      },
    );

    this.socket.on(
      "call:signal",
      async (e: {
        callId: string;
        fromUserId: string;
        data: { sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit };
      }) => {
        if (!this.session || this.session.callId !== e.callId) return;
        await this.handleSignal(e.data);
      },
    );
  }

  private async getUserMedia(video: boolean): Promise<MediaStream> {
    const constraints: MediaStreamConstraints = {
      audio: true,
      video: video
        ? { width: { ideal: 1280 }, height: { ideal: 720 } }
        : false,
    };
    return navigator.mediaDevices.getUserMedia(constraints);
  }

  private async ensureLocalStream(video: boolean): Promise<MediaStream> {
    if (this.localStream) return this.localStream;
    this.localStream = await this.getUserMedia(video);
    this.opts.onLocalStream(this.localStream);
    this.opts.onLocalVideoChange(
      this.localStream.getVideoTracks().some((t) => t.enabled),
    );
    return this.localStream;
  }

  private async startPeer(): Promise<void> {
    if (!this.session) return;
    const stream = await this.ensureLocalStream(this.session.kind === "video");
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.pc = pc;
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));

    pc.onicecandidate = (ev) => {
      if (ev.candidate && this.session) {
        this.socket.emit("call:signal", {
          toUserId: this.session.peerUserId,
          callId: this.session.callId,
          data: { ice: ev.candidate.toJSON() },
        });
      }
    };

    pc.ontrack = (ev) => {
      const remote = ev.streams[0] ?? new MediaStream([ev.track]);
      this.opts.onRemoteStream(remote);
      const updateRemoteVideo = () => {
        const hasLiveVideo = remote
          .getVideoTracks()
          .some((t) => !t.muted && t.readyState === "live" && t.enabled);
        this.opts.onRemoteVideoChange(hasLiveVideo);
      };
      updateRemoteVideo();
      ev.track.addEventListener("mute", updateRemoteVideo);
      ev.track.addEventListener("unmute", updateRemoteVideo);
      ev.track.addEventListener("ended", () => {
        this.opts.onRemoteVideoChange(false);
      });
    };

    pc.onnegotiationneeded = async () => {
      // Only the caller (or whichever side toggled video) initiates renegotiation.
      // We guard against firing before the initial offer/answer cycle is done.
      if (!this.session || !this.pc) return;
      if (this.negotiating) return;
      try {
        this.negotiating = true;
        const offer = await this.pc.createOffer();
        if (this.pc.signalingState !== "stable") return;
        await this.pc.setLocalDescription(offer);
        this.socket.emit("call:signal", {
          toUserId: this.session.peerUserId,
          callId: this.session.callId,
          data: { sdp: this.pc.localDescription ?? offer },
        });
      } catch {
        // ignore
      } finally {
        this.negotiating = false;
      }
    };

    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (s === "connected") this.opts.onState("connected");
      if (s === "failed" || s === "disconnected" || s === "closed") {
        if (this.session) this.endCall();
      }
    };
  }

  private async createAndSendOffer(): Promise<void> {
    if (!this.pc || !this.session) return;
    this.negotiating = true;
    try {
      const offer = await this.pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
      await this.pc.setLocalDescription(offer);
      this.socket.emit("call:signal", {
        toUserId: this.session.peerUserId,
        callId: this.session.callId,
        data: { sdp: offer },
      });
    } finally {
      this.negotiating = false;
    }
  }

  private async handleSignal(data: {
    sdp?: RTCSessionDescriptionInit;
    ice?: RTCIceCandidateInit;
  }): Promise<void> {
    if (data.sdp) {
      if (!this.pc) {
        this.opts.onState("connecting");
        await this.startPeer();
      }
      const pc = this.pc!;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
      } catch {
        return;
      }
      this.remoteDescSet = true;
      for (const c of this.pendingIce) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(c));
        } catch {
          // ignore
        }
      }
      this.pendingIce = [];

      if (data.sdp.type === "offer") {
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (this.session) {
          this.socket.emit("call:signal", {
            toUserId: this.session.peerUserId,
            callId: this.session.callId,
            data: { sdp: answer },
          });
        }
      }
    } else if (data.ice) {
      if (this.pc && this.remoteDescSet) {
        try {
          await this.pc.addIceCandidate(new RTCIceCandidate(data.ice));
        } catch {
          // ignore
        }
      } else {
        this.pendingIce.push(data.ice);
      }
    }
  }

  async startCall(peerUserId: string, kind: CallKind = "audio"): Promise<void> {
    if (this.session) return;
    const callId = crypto.randomUUID();
    this.session = { callId, peerUserId, isCaller: true, kind };

    try {
      await this.ensureLocalStream(kind === "video");
    } catch (err) {
      this.cleanup();
      this.opts.onState("ended");
      this.opts.onEnded(
        err instanceof Error
          ? `${kind === "video" ? "Camera/Mic" : "Microphone"} error: ${err.message}`
          : `${kind === "video" ? "Camera/Mic" : "Microphone"} unavailable`,
      );
      return;
    }

    this.opts.onState("calling");
    this.socket.emit("call:invite", {
      toUserId: peerUserId,
      callId,
      kind,
    });
  }

  async acceptIncoming(): Promise<void> {
    if (!this.session || this.session.isCaller) return;
    const wantVideo = this.session.kind === "video";
    try {
      await this.ensureLocalStream(wantVideo);
    } catch (err) {
      this.rejectIncoming(wantVideo ? "camera-denied" : "mic-denied");
      this.opts.onEnded(
        err instanceof Error
          ? `${wantVideo ? "Camera/Mic" : "Microphone"} error: ${err.message}`
          : `${wantVideo ? "Camera/Mic" : "Microphone"} unavailable`,
      );
      return;
    }
    this.opts.onState("connecting");
    await this.startPeer();
    this.socket.emit("call:accept", {
      toUserId: this.session.peerUserId,
      callId: this.session.callId,
    });
  }

  rejectIncoming(reason = "rejected"): void {
    if (!this.session || this.session.isCaller) return;
    this.socket.emit("call:reject", {
      toUserId: this.session.peerUserId,
      callId: this.session.callId,
      reason,
    });
    this.cleanup();
    this.opts.onState("ended");
    this.opts.onEnded(reason);
  }

  endCall(): void {
    if (!this.session) return;
    this.socket.emit("call:end", {
      toUserId: this.session.peerUserId,
      callId: this.session.callId,
    });
    this.cleanup();
    this.opts.onState("ended");
    this.opts.onEnded("Call ended");
  }

  setMuted(muted: boolean): void {
    this.localStream?.getAudioTracks().forEach((t) => {
      t.enabled = !muted;
    });
  }

  /**
   * Toggle the local video track on/off mid-call.
   * - If a video track exists in the local stream, just enable/disable it
   *   (no renegotiation needed; the receiver sees a "muted" track).
   * - If turning on but no video sender exists yet, acquire a camera track and
   *   add it to the peer connection — onnegotiationneeded fires automatically.
   */
  async setVideoEnabled(enabled: boolean): Promise<void> {
    if (!this.localStream) return;

    const existingTracks = this.localStream.getVideoTracks();

    if (existingTracks.length > 0) {
      existingTracks.forEach((t) => {
        t.enabled = enabled;
      });
      this.opts.onLocalStream(this.localStream);
      this.opts.onLocalVideoChange(enabled);
      return;
    }

    if (!enabled) return;

    // Need to acquire a camera track and add it.
    let cameraStream: MediaStream;
    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
    } catch (err) {
      this.opts.onEnded(
        err instanceof Error
          ? `Camera error: ${err.message}`
          : "Camera unavailable",
      );
      return;
    }

    const videoTrack = cameraStream.getVideoTracks()[0];
    if (!videoTrack) return;

    this.localStream.addTrack(videoTrack);
    if (this.pc) {
      this.pc.addTrack(videoTrack, this.localStream);
    }

    this.opts.onLocalStream(this.localStream);
    this.opts.onLocalVideoChange(true);

    if (this.session) {
      this.session = { ...this.session, kind: "video" };
    }
  }

  destroy(): void {
    this.socket.off("call:invite");
    this.socket.off("call:accept");
    this.socket.off("call:reject");
    this.socket.off("call:end");
    this.socket.off("call:signal");
    this.cleanup();
  }

  private cleanup(): void {
    if (this.pc) {
      try {
        this.pc.getSenders().forEach((s) => {
          try {
            s.track?.stop();
          } catch {
            // ignore
          }
        });
        this.pc.close();
      } catch {
        // ignore
      }
      this.pc = null;
    }
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = null;
    }
    this.opts.onLocalStream(null);
    this.opts.onRemoteStream(null);
    this.opts.onLocalVideoChange(false);
    this.opts.onRemoteVideoChange(false);
    this.session = null;
    this.pendingIce = [];
    this.remoteDescSet = false;
    this.negotiating = false;
  }
}
