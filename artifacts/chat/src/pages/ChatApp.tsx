import { useEffect, useRef, useState } from "react";
import { useAuth } from "@clerk/react";
import { Sidebar } from "@/components/chat/Sidebar";
import { ConversationView } from "@/components/chat/ConversationView";
import { CallOverlay } from "@/components/chat/CallOverlay";
import { connectSocket, disconnectSocket } from "@/lib/socket";
import {
  CallManager,
  type CallKind,
  type CallState,
  type CallSession,
} from "@/lib/webrtc";
import type { Socket } from "socket.io-client";
import type { ConversationWithPeer } from "@workspace/api-client-react";
import { MessageCircle } from "lucide-react";

export default function ChatApp() {
  const { getToken, isSignedIn } = useAuth();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [selected, setSelected] = useState<ConversationWithPeer | null>(null);

  // Call state
  const callManagerRef = useRef<CallManager | null>(null);
  const [callState, setCallState] = useState<CallState>("idle");
  const [callSession, setCallSession] = useState<CallSession | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [localVideoEnabled, setLocalVideoEnabled] = useState(false);
  const [remoteVideoEnabled, setRemoteVideoEnabled] = useState(false);
  const [callError, setCallError] = useState<string | null>(null);

  useEffect(() => {
    if (!isSignedIn) return;
    let active = true;
    let s: Socket | null = null;

    (async () => {
      try {
        s = await connectSocket(() => getToken());
        if (!active) return;
        setSocket(s);
        const onConnect = () => setConnected(true);
        const onDisconnect = () => setConnected(false);
        s.on("connect", onConnect);
        s.on("disconnect", onDisconnect);
        if (s.connected) setConnected(true);

        callManagerRef.current?.destroy();
        callManagerRef.current = new CallManager({
          socket: s,
          onState: (st) => setCallState(st),
          onLocalStream: (stream) => setLocalStream(stream),
          onRemoteStream: (stream) => setRemoteStream(stream),
          onLocalVideoChange: (enabled) => setLocalVideoEnabled(enabled),
          onRemoteVideoChange: (enabled) => setRemoteVideoEnabled(enabled),
          onIncoming: (sess) => {
            setCallSession(sess);
            setCallError(null);
          },
          onEnded: (reason) => {
            setCallError(reason ?? null);
          },
        });
      } catch (err) {
        console.error("Socket connection failed", err);
      }
    })();

    return () => {
      active = false;
      callManagerRef.current?.destroy();
      callManagerRef.current = null;
      disconnectSocket();
      setSocket(null);
      setConnected(false);
    };
  }, [isSignedIn, getToken]);

  const startCall = async (kind: CallKind) => {
    if (!selected || !callManagerRef.current) return;
    setCallError(null);
    setCallSession({
      callId: "",
      peerUserId: selected.peer.id,
      isCaller: true,
      kind,
    });
    await callManagerRef.current.startCall(selected.peer.id, kind);
    const real = callManagerRef.current.getSession();
    if (real) setCallSession(real);
  };

  const callActive = callState !== "idle" && callState !== "ended";

  return (
    <div className="flex h-[100dvh] bg-background">
      <Sidebar
        selectedId={selected?.id ?? null}
        onSelect={setSelected}
        socketConnected={connected}
      />
      {selected ? (
        <ConversationView
          conversation={selected}
          socket={socket}
          onStartCall={() => startCall("audio")}
          onStartVideoCall={() => startCall("video")}
          callActive={callActive}
        />
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center bg-[#efeae2] text-center px-6">
          <div className="bg-white rounded-full p-6 shadow-sm mb-5">
            <MessageCircle className="h-10 w-10 text-emerald-600" />
          </div>
          <h2 className="text-2xl font-semibold">Select a conversation</h2>
          <p className="text-muted-foreground mt-2 max-w-sm">
            Pick a chat from the sidebar or start a new one to begin messaging
            in real time.
          </p>
        </div>
      )}

      <CallOverlay
        state={callState}
        session={callSession}
        localStream={localStream}
        remoteStream={remoteStream}
        localVideoEnabled={localVideoEnabled}
        remoteVideoEnabled={remoteVideoEnabled}
        errorMessage={callError}
        onAccept={() => callManagerRef.current?.acceptIncoming()}
        onReject={() => callManagerRef.current?.rejectIncoming()}
        onHangup={() => callManagerRef.current?.endCall()}
        onToggleMute={(m) => callManagerRef.current?.setMuted(m)}
        onToggleVideo={(v) => callManagerRef.current?.setVideoEnabled(v)}
        onDismiss={() => {
          setCallState("idle");
          setCallSession(null);
          setCallError(null);
        }}
      />
    </div>
  );
}
