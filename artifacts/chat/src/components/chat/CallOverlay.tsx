import { useEffect, useRef, useState } from "react";
import { useListUsers, type UserWithPresence } from "@workspace/api-client-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Mic, MicOff, Phone, PhoneOff } from "lucide-react";
import type { CallState, CallSession } from "@/lib/webrtc";
import { cn } from "@/lib/utils";

interface Props {
  state: CallState;
  session: CallSession | null;
  remoteStream: MediaStream | null;
  errorMessage: string | null;
  onAccept: () => void;
  onReject: () => void;
  onHangup: () => void;
  onToggleMute: (muted: boolean) => void;
  onDismiss: () => void;
}

export function CallOverlay({
  state,
  session,
  remoteStream,
  errorMessage,
  onAccept,
  onReject,
  onHangup,
  onToggleMute,
  onDismiss,
}: Props) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [muted, setMuted] = useState(false);
  const [duration, setDuration] = useState(0);
  const { data: users = [] } = useListUsers();

  // Attach remote stream
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    if (remoteStream) {
      el.srcObject = remoteStream;
      el.play().catch(() => {
        // some browsers require a click first; the call UI itself counts
      });
    } else {
      el.srcObject = null;
    }
  }, [remoteStream]);

  // Call duration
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

  // Reset mute on close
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
        return "Calling…";
      case "ringing":
        return "Incoming voice call";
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
        className="max-w-sm border-0 bg-gradient-to-b from-emerald-700 to-emerald-900 text-white p-0 overflow-hidden"
        onInteractOutside={(e) => {
          if (state !== "ended") e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          if (state !== "ended") e.preventDefault();
        }}
      >
        <DialogTitle className="sr-only">Voice call</DialogTitle>
        <audio ref={audioRef} autoPlay playsInline />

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

          <div className="mt-10 flex items-center justify-center gap-6">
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
                  <Phone className="h-6 w-6" />
                </Button>
              </>
            ) : state === "connected" ? (
              <>
                <Button
                  size="icon"
                  variant="ghost"
                  className={cn(
                    "h-12 w-12 rounded-full text-white hover:bg-white/15",
                    muted && "bg-white/20",
                  )}
                  onClick={() => handleMute(!muted)}
                  title={muted ? "Unmute" : "Mute"}
                >
                  {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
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
      </DialogContent>
    </Dialog>
  );
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}
