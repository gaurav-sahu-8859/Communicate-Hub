import { useEffect, useState } from "react";
import { useAuth } from "@clerk/react";
import { Sidebar } from "@/components/chat/Sidebar";
import { ConversationView } from "@/components/chat/ConversationView";
import { connectSocket, disconnectSocket } from "@/lib/socket";
import type { Socket } from "socket.io-client";
import type { ConversationWithPeer } from "@workspace/api-client-react";
import { MessageCircle } from "lucide-react";

export default function ChatApp() {
  const { getToken, isSignedIn } = useAuth();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [selected, setSelected] = useState<ConversationWithPeer | null>(null);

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
      } catch (err) {
        console.error("Socket connection failed", err);
      }
    })();

    return () => {
      active = false;
      disconnectSocket();
      setSocket(null);
      setConnected(false);
    };
  }, [isSignedIn, getToken]);

  return (
    <div className="flex h-[100dvh] bg-background">
      <Sidebar
        selectedId={selected?.id ?? null}
        onSelect={setSelected}
        socketConnected={connected}
      />
      {selected ? (
        <ConversationView conversation={selected} socket={socket} />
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
    </div>
  );
}
