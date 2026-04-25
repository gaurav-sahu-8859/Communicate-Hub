import type { Socket } from "socket.io-client";

export type CallState =
  | "idle"
  | "calling"
  | "ringing"
  | "connecting"
  | "connected"
  | "ended";

export interface CallSession {
  callId: string;
  peerUserId: string;
  isCaller: boolean;
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
];

interface CallManagerOptions {
  socket: Socket;
  onState: (state: CallState) => void;
  onRemoteStream: (stream: MediaStream | null) => void;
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

  constructor(opts: CallManagerOptions) {
    this.opts = opts;
    this.socket = opts.socket;
    this.bindSocket();
  }

  getSession(): CallSession | null {
    return this.session;
  }

  private bindSocket() {
    this.socket.on("call:invite", (e: { callId: string; fromUserId: string }) => {
      // If already in a call, auto-reject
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
      };
      this.opts.onIncoming(this.session);
      this.opts.onState("ringing");
    });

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

  private async getMicStream(): Promise<MediaStream> {
    if (this.localStream) return this.localStream;
    this.localStream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: false,
    });
    return this.localStream;
  }

  private async startPeer(): Promise<void> {
    const stream = await this.getMicStream();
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

    const remote = new MediaStream();
    pc.ontrack = (ev) => {
      ev.streams[0]?.getTracks().forEach((t) => remote.addTrack(t));
      if (ev.streams[0]) {
        this.opts.onRemoteStream(ev.streams[0]);
      } else {
        this.opts.onRemoteStream(remote);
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
    const offer = await this.pc.createOffer({ offerToReceiveAudio: true });
    await this.pc.setLocalDescription(offer);
    this.socket.emit("call:signal", {
      toUserId: this.session.peerUserId,
      callId: this.session.callId,
      data: { sdp: offer },
    });
  }

  private async handleSignal(data: {
    sdp?: RTCSessionDescriptionInit;
    ice?: RTCIceCandidateInit;
  }): Promise<void> {
    if (data.sdp) {
      // Callee receives offer first — make sure peer is up
      if (!this.pc) {
        this.opts.onState("connecting");
        await this.startPeer();
      }
      const pc = this.pc!;
      await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
      this.remoteDescSet = true;
      // Flush any queued ICE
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

  async startCall(peerUserId: string): Promise<void> {
    if (this.session) return;
    const callId = crypto.randomUUID();
    this.session = { callId, peerUserId, isCaller: true };

    // Pre-acquire mic so we can fail fast on permission denial
    try {
      await this.getMicStream();
    } catch (err) {
      this.cleanup();
      this.opts.onState("ended");
      this.opts.onEnded(
        err instanceof Error
          ? `Microphone error: ${err.message}`
          : "Microphone unavailable",
      );
      return;
    }

    this.opts.onState("calling");
    this.socket.emit("call:invite", { toUserId: peerUserId, callId });
  }

  async acceptIncoming(): Promise<void> {
    if (!this.session || this.session.isCaller) return;
    try {
      await this.getMicStream();
    } catch (err) {
      this.rejectIncoming("mic-denied");
      this.opts.onEnded(
        err instanceof Error
          ? `Microphone error: ${err.message}`
          : "Microphone unavailable",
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
    this.opts.onRemoteStream(null);
    this.session = null;
    this.pendingIce = [];
    this.remoteDescSet = false;
  }
}
