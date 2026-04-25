import { useEffect, useRef, useState } from "react";
import { useListUsers, type UserWithPresence } from "@workspace/api-client-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Video,
  VideoOff,
} from "lucide-react";
import type { CallState, CallSession } from "@/lib/webrtc";
import { cn } from "@/lib/utils";

interface Props {
  state: CallState;
  session: CallSession | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  localVideoEnabled: boolean;
  remoteVideoEnabled: boolean;
  errorMessage: string | null;
  onAccept: () => void;
  onReject: () => void;
  onHangup: () => void;
  onToggleMute: (muted: boolean) => void;
  onToggleVideo: (enabled: boolean) => void;
  onDismiss: () => void;
}

export function CallOverlay({
  state,
  session,
  localStream,
  remoteStream,
  localVideoEnabled,
  remoteVideoEnabled,
  errorMessage,
  onAccept,
  onReject,
  onHangup,
  onToggleMute,
  onToggleVideo,
  onDismiss,
}: Props) {
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(false);
  const [duration, setDuration] = useState(0);
  const { data: users = [] } = useListUsers();

  const showVideoLayout = localVideoEnabled || remoteVideoEnabled;

  // Wire remote stream to both audio (always) and video (when present)
  useEffect(() => {
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = remoteStream;
      if (remoteStream) {
        remoteAudioRef.current.play().catch(() => {});
      }
    }
  }, [remoteStream]);

  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteVideoEnabled
        ? remoteStream
        : null;
      if (remoteVideoEnabled && remoteStream) {
        remoteVideoRef.current.play().catch(() => {});
      }
    }
  }, [remoteStream, remoteVideoEnabled]);

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localVideoEnabled ? localStream : null;
      if (localVideoEnabled && localStream) {
        localVideoRef.current.play().catch(() => {});
      }
    }
  }, [localStream, localVideoEnabled]);

  // Call duration timer
  useEffect(() => {
    if (state !== "connected") {
      setDuration(0);
      return;
    }
    const start = Date.now();
    const t = window.setInterval(() => {
      setDuration(Math.floor((Date.now() - start) / 1000));
    }, 1000);
    return () => clearInterval(t);
  }, [state]);

  // Reset mute when overlay closes
  useEffect(() => {
    if (state === "idle" || state === "ended") setMuted(false);
  }, [state]);

  const peer: UserWithPresence | undefined = session
    ? users.find((u) => u.id === session.peerUserId)
    : undefined;

  const open =
    state === "calling" ||
    state === "ringing" ||
    state === "connecting" ||
    state === "connected" ||
    state === "ended";

  const handleMute = (next: boolean) => {
    setMuted(next);
    onToggleMute(next);
  };

  const statusText = (() => {
    switch (state) {
      case "calling":
        return session?.kind === "video" ? "Calling… (video)" : "Calling…";
      case "ringing":
        return session?.kind === "video"
          ? "Incoming video call"
          : "Incoming voice call";
      case "connecting":
        return "Connecting…";
      case "connected":
        return formatDuration(duration);
      case "ended":
        return errorMessage ?? "Call ended";
      default:
        return "";
    }
  })();

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o && state === "ended") onDismiss();
      }}
    >
      <DialogContent
        className={cn(
          "border-0 bg-gradient-to-b from-emerald-700 to-emerald-900 text-white p-0 overflow-hidden",
          showVideoLayout && state === "connected"
            ? "max-w-3xl w-[92vw]"
            : "max-w-sm",
        )}
        onInteractOutside={(e) => {
          if (state !== "ended") e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          if (state !== "ended") e.preventDefault();
        }}
      >
        <DialogTitle className="sr-only">
          {session?.kind === "video" ? "Video call" : "Voice call"}
        </DialogTitle>
        <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

        {showVideoLayout && state === "connected" ? (
          // ── Video layout ────────────────────────────────────────────────
          <div className="relative bg-slate-900 aspect-video">
            {/* Remote video fills the frame, with a fallback avatar when off */}
            {remoteVideoEnabled ? (
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                className="absolute inset-0 h-full w-full object-cover bg-black"
              />
            ) : (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-emerald-900">
                <Avatar className="h-28 w-28 border-4 border-emerald-400/50">
                  <AvatarImage src={peer?.avatarUrl ?? undefined} />
                  <AvatarFallback className="text-3xl bg-emerald-600 text-white">
                    {(peer?.displayName ?? "?").slice(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <p className="mt-3 text-sm text-emerald-100/80">
                  Camera off
                </p>
              </div>
            )}

            {/* Header overlay */}
            <div className="absolute top-0 inset-x-0 bg-gradient-to-b from-black/50 to-transparent p-4">
              <div className="text-white">
                <div className="font-semibold">{peer?.displayName}</div>
                <div className="text-xs text-white/80">{statusText}</div>
              </div>
            </div>

            {/* Local PIP */}
            <div className="absolute bottom-24 right-4 w-32 sm:w-40 aspect-video rounded-lg overflow-hidden bg-black border border-white/30 shadow-lg">
              {localVideoEnabled && localStream ? (
                <video
                  ref={localVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="h-full w-full object-cover -scale-x-100"
                />
              ) : (
                <div className="h-full w-full flex items-center justify-center text-white/70 text-xs">
                  <VideoOff className="h-5 w-5" />
                </div>
              )}
            </div>

            {/* Controls overlay */}
            <div className="absolute bottom-0 inset-x-0 p-4 flex items-center justify-center gap-4 bg-gradient-to-t from-black/60 to-transparent">
              <CallControls
                muted={muted}
                videoEnabled={localVideoEnabled}
                onMute={handleMute}
                onVideo={onToggleVideo}
                onHangup={onHangup}
              />
            </div>
          </div>
        ) : (
          // ── Audio / pre-connect layout ─────────────────────────────────
          <div className="px-8 py-10 flex flex-col items-center text-center">
            <div
              className={cn(
                "rounded-full",
                state === "calling" || state === "ringing"
                  ? "ring-4 ring-emerald-400/40 animate-pulse"
                  : "",
              )}
            >
              <Avatar className="h-28 w-28 border-4 border-emerald-400/50">
                <AvatarImage src={peer?.avatarUrl ?? undefined} />
                <AvatarFallback className="text-3xl bg-emerald-600 text-white">
                  {(peer?.displayName ?? "?").slice(0, 2).toUpperCase()}
                </AvatarFallback>
              </Avatar>
            </div>

            <h2 className="mt-5 text-2xl font-semibold">
              {peer?.displayName ?? "Unknown"}
            </h2>
            <p className="mt-1 text-sm text-emerald-100/90">{statusText}</p>

            <div className="mt-10 flex items-center justify-center gap-4">
              {state === "ringing" ? (
                <>
                  <Button
                    size="icon"
                    className="h-14 w-14 rounded-full bg-rose-500 hover:bg-rose-600"
                    onClick={onReject}
                    title="Decline"
                  >
                    <PhoneOff className="h-6 w-6" />
                  </Button>
                  <Button
                    size="icon"
                    className="h-14 w-14 rounded-full bg-emerald-500 hover:bg-emerald-400"
                    onClick={onAccept}
                    title="Accept"
                  >
                    {session?.kind === "video" ? (
                      <Video className="h-6 w-6" />
                    ) : (
                      <Phone className="h-6 w-6" />
                    )}
                  </Button>
                </>
              ) : state === "connected" ? (
                <CallControls
                  muted={muted}
                  videoEnabled={localVideoEnabled}
                  onMute={handleMute}
                  onVideo={onToggleVideo}
                  onHangup={onHangup}
                />
              ) : state === "calling" || state === "connecting" ? (
                <Button
                  size="icon"
                  className="h-14 w-14 rounded-full bg-rose-500 hover:bg-rose-600"
                  onClick={onHangup}
                  title="Cancel"
                >
                  <PhoneOff className="h-6 w-6" />
                </Button>
              ) : state === "ended" ? (
                <Button
                  variant="secondary"
                  onClick={onDismiss}
                  className="bg-white/10 hover:bg-white/20 text-white border-0"
                >
                  Close
                </Button>
              ) : null}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function CallControls({
  muted,
  videoEnabled,
  onMute,
  onVideo,
  onHangup,
}: {
  muted: boolean;
  videoEnabled: boolean;
  onMute: (next: boolean) => void;
  onVideo: (next: boolean) => void;
  onHangup: () => void;
}) {
  return (
    <>
      <Button
        size="icon"
        variant="ghost"
        className={cn(
          "h-12 w-12 rounded-full text-white hover:bg-white/15",
          muted && "bg-white/20",
        )}
        onClick={() => onMute(!muted)}
        title={muted ? "Unmute" : "Mute"}
      >
        {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
      </Button>
      <Button
        size="icon"
        variant="ghost"
        className={cn(
          "h-12 w-12 rounded-full text-white hover:bg-white/15",
          !videoEnabled && "bg-white/20",
        )}
        onClick={() => onVideo(!videoEnabled)}
        title={videoEnabled ? "Turn off camera" : "Turn on camera"}
      >
        {videoEnabled ? (
          <Video className="h-5 w-5" />
        ) : (
          <VideoOff className="h-5 w-5" />
        )}
      </Button>
      <Button
        size="icon"
        className="h-14 w-14 rounded-full bg-rose-500 hover:bg-rose-600"
        onClick={onHangup}
        title="Hang up"
      >
        <PhoneOff className="h-6 w-6" />
      </Button>
    </>
  );
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}
