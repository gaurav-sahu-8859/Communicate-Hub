import { useEffect, useMemo, useRef, useState } from "react";
import { useUser } from "@clerk/react";
import {
  useListMessages,
  useSendMessage,
  type ConversationWithPeer,
  type Message,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Phone, Send, Video } from "lucide-react";
import { formatTime, formatRelative } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { Socket } from "socket.io-client";

interface Props {
  conversation: ConversationWithPeer;
  socket: Socket | null;
  onStartCall: () => void;
  onStartVideoCall: () => void;
  callActive: boolean;
}

export function ConversationView({
  conversation,
  socket,
  onStartCall,
  onStartVideoCall,
  callActive,
}: Props) {
  const { user: clerkUser } = useUser();
  const queryClient = useQueryClient();
  const { data: messages = [], refetch } = useListMessages(conversation.id, {
    query: {
      queryKey: [`/api/conversations/${conversation.id}/messages`],
      refetchInterval: 30_000,
    },
  });
  const { mutate: sendMessage, isPending } = useSendMessage();
  const [draft, setDraft] = useState("");
  const [peerTyping, setPeerTyping] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const typingTimeout = useRef<number | null>(null);
  const peerTypingTimeout = useRef<number | null>(null);

  // Local socket presence override for the open conversation
  const [peerOnline, setPeerOnline] = useState(conversation.peer.online);
  useEffect(() => {
    setPeerOnline(conversation.peer.online);
  }, [conversation.peer.id, conversation.peer.online]);

  // Subscribe to incoming messages and presence/typing
  useEffect(() => {
    if (!socket) return;

    const handleNew = (msg: Message) => {
      if (msg.conversationId !== conversation.id) {
        // refresh sidebar list for other conversations
        void queryClient.invalidateQueries({
          queryKey: [`/api/conversations`],
        });
        return;
      }
      void refetch();
      void queryClient.invalidateQueries({
        queryKey: [`/api/conversations`],
      });
    };

    const handleTyping = (e: {
      conversationId: string;
      userId: string;
      typing: boolean;
    }) => {
      if (e.conversationId !== conversation.id) return;
      if (e.userId === conversation.peer.id) {
        setPeerTyping(e.typing);
        if (peerTypingTimeout.current) {
          clearTimeout(peerTypingTimeout.current);
        }
        if (e.typing) {
          peerTypingTimeout.current = window.setTimeout(
            () => setPeerTyping(false),
            3500,
          );
        }
      }
    };

    const handlePresence = (e: { userId: string; online: boolean }) => {
      if (e.userId === conversation.peer.id) {
        setPeerOnline(e.online);
      }
      void queryClient.invalidateQueries({
        queryKey: [`/api/users`],
      });
      void queryClient.invalidateQueries({
        queryKey: [`/api/conversations`],
      });
    };

    socket.on("message:new", handleNew);
    socket.on("typing", handleTyping);
    socket.on("presence:update", handlePresence);

    return () => {
      socket.off("message:new", handleNew);
      socket.off("typing", handleTyping);
      socket.off("presence:update", handlePresence);
      if (peerTypingTimeout.current) clearTimeout(peerTypingTimeout.current);
    };
  }, [socket, conversation.id, conversation.peer.id, refetch, queryClient]);

  // Auto-scroll on new messages / conversation change
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, conversation.id]);

  const grouped = useMemo(() => groupMessagesByDay(messages), [messages]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const body = draft.trim();
    if (!body || isPending) return;
    sendMessage(
      { conversationId: conversation.id, data: { body } },
      {
        onSuccess: () => {
          void queryClient.invalidateQueries({
            queryKey: [`/api/conversations`],
          });
          void refetch();
        },
      },
    );
    setDraft("");
    socket?.emit("typing", { conversationId: conversation.id, typing: false });
  };

  const handleDraftChange = (val: string) => {
    setDraft(val);
    if (!socket) return;
    socket.emit("typing", { conversationId: conversation.id, typing: true });
    if (typingTimeout.current) clearTimeout(typingTimeout.current);
    typingTimeout.current = window.setTimeout(() => {
      socket.emit("typing", { conversationId: conversation.id, typing: false });
    }, 1500);
  };

  const peer = conversation.peer;

  return (
    <section className="flex-1 flex flex-col h-[100dvh] bg-[#efeae2]">
      <header className="flex items-center gap-3 px-4 py-3 border-b bg-white">
        <Avatar className="h-10 w-10">
          <AvatarImage src={peer.avatarUrl ?? undefined} />
          <AvatarFallback>
            {peer.displayName.slice(0, 2).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="flex-1 min-w-0">
          <div className="font-semibold leading-tight truncate">
            {peer.displayName}
          </div>
          <div className="text-xs text-muted-foreground">
            {peerTyping
              ? "typing…"
              : peerOnline
                ? "online"
                : peer.lastSeenAt
                  ? `last seen ${formatRelative(peer.lastSeenAt)} ago`
                  : "offline"}
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          title="Video call"
          onClick={onStartVideoCall}
          disabled={callActive}
          className="text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50"
        >
          <Video className="h-5 w-5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          title="Voice call"
          onClick={onStartCall}
          disabled={callActive}
          className="text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50"
        >
          <Phone className="h-5 w-5" />
        </Button>
      </header>

      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-6 space-y-4">
        {grouped.map((g) => (
          <div key={g.day}>
            <div className="text-center my-4">
              <span className="text-xs bg-white/80 px-3 py-1 rounded-full text-muted-foreground shadow-sm">
                {g.day}
              </span>
            </div>
            <div className="space-y-1.5">
              {g.items.map((m) => {
                const mine = m.senderId !== peer.id;
                return (
                  <div
                    key={m.id}
                    className={cn(
                      "flex",
                      mine ? "justify-end" : "justify-start",
                    )}
                  >
                    <div
                      className={cn(
                        "max-w-[70%] rounded-2xl px-3.5 py-2 shadow-sm",
                        mine
                          ? "bg-emerald-100 rounded-br-sm text-emerald-950"
                          : "bg-white rounded-bl-sm",
                      )}
                    >
                      <div className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                        {m.body}
                      </div>
                      <div className="text-[10px] text-muted-foreground text-right mt-0.5">
                        {formatTime(m.createdAt)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
        {messages.length === 0 && (
          <div className="text-center text-sm text-muted-foreground mt-12">
            No messages yet. Send the first one!
          </div>
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 p-3 border-t bg-white"
      >
        <Input
          value={draft}
          onChange={(e) => handleDraftChange(e.target.value)}
          placeholder={`Message ${peer.displayName}…`}
          className="flex-1"
          autoFocus
          disabled={isPending}
        />
        <Button
          type="submit"
          size="icon"
          className="bg-emerald-600 hover:bg-emerald-700"
          disabled={!draft.trim() || isPending}
        >
          <Send className="h-4 w-4" />
        </Button>
      </form>

      {/* Suppress unused warning */}
      <span className="hidden">{clerkUser?.id}</span>
    </section>
  );
}

function groupMessagesByDay(messages: Message[]) {
  const map = new Map<string, Message[]>();
  for (const m of messages) {
    const d = new Date(m.createdAt);
    const key = d.toLocaleDateString(undefined, {
      weekday: "long",
      month: "short",
      day: "numeric",
    });
    const arr = map.get(key) ?? [];
    arr.push(m);
    map.set(key, arr);
  }
  return Array.from(map.entries()).map(([day, items]) => ({ day, items }));
}
