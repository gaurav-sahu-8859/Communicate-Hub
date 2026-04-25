import { useState } from "react";
import { useUser, useClerk } from "@clerk/react";
import {
  useListConversations,
  useListUsers,
  useCreateOrGetConversation,
  type ConversationWithPeer,
  type UserWithPresence,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { LogOut, Plus, Search, Wifi, WifiOff } from "lucide-react";
import { formatRelative } from "@/lib/time";
import { cn } from "@/lib/utils";

interface Props {
  selectedId: string | null;
  onSelect: (conv: ConversationWithPeer) => void;
  socketConnected: boolean;
}

export function Sidebar({ selectedId, onSelect, socketConnected }: Props) {
  const { user } = useUser();
  const { signOut } = useClerk();
  const [search, setSearch] = useState("");
  const [newOpen, setNewOpen] = useState(false);

  const { data: conversations = [] } = useListConversations({
    query: {
      queryKey: ["/api/conversations"],
      refetchInterval: 15000,
    },
  });

  const filtered = conversations.filter((c) =>
    c.peer.displayName.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <aside className="w-80 border-r bg-white flex flex-col h-[100dvh]">
      <div className="p-4 border-b flex items-center gap-3">
        <Avatar className="h-10 w-10">
          <AvatarImage src={user?.imageUrl} />
          <AvatarFallback>
            {(user?.firstName?.[0] ?? user?.username?.[0] ?? "?").toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="flex-1 min-w-0">
          <div className="font-semibold truncate">
            {user?.fullName || user?.username || "You"}
          </div>
          <div className="text-xs text-muted-foreground flex items-center gap-1">
            {socketConnected ? (
              <>
                <Wifi className="h-3 w-3 text-emerald-600" /> online
              </>
            ) : (
              <>
                <WifiOff className="h-3 w-3 text-muted-foreground" /> connecting…
              </>
            )}
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          title="Sign out"
          onClick={() => signOut()}
        >
          <LogOut className="h-4 w-4" />
        </Button>
      </div>

      <div className="p-3 border-b flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search chats"
            className="pl-8"
          />
        </div>
        <Dialog open={newOpen} onOpenChange={setNewOpen}>
          <DialogTrigger asChild>
            <Button
              size="icon"
              className="bg-emerald-600 hover:bg-emerald-700"
              title="New chat"
            >
              <Plus className="h-4 w-4" />
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Start a new chat</DialogTitle>
            </DialogHeader>
            <NewChatPicker
              onPicked={(conv) => {
                setNewOpen(false);
                onSelect(conv);
              }}
            />
          </DialogContent>
        </Dialog>
      </div>

      <div className="flex-1 overflow-y-auto">
        {filtered.length === 0 ? (
          <div className="p-6 text-center text-sm text-muted-foreground">
            No conversations yet. Click + to find someone to chat with.
          </div>
        ) : (
          filtered.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onSelect(c)}
              className={cn(
                "w-full text-left px-3 py-3 flex items-center gap-3 border-b transition-colors hover:bg-muted/60",
                selectedId === c.id && "bg-emerald-50 hover:bg-emerald-50",
              )}
            >
              <div className="relative">
                <Avatar className="h-11 w-11">
                  <AvatarImage src={c.peer.avatarUrl ?? undefined} />
                  <AvatarFallback>
                    {c.peer.displayName.slice(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                {c.peer.online && (
                  <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 border-2 border-white" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-medium truncate">{c.peer.displayName}</div>
                  <div className="text-xs text-muted-foreground shrink-0">
                    {c.lastMessage
                      ? formatRelative(c.lastMessage.createdAt)
                      : ""}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm text-muted-foreground truncate">
                    {c.lastMessage?.body ?? "Say hello 👋"}
                  </div>
                  {c.unreadCount > 0 && (
                    <span className="text-xs bg-emerald-600 text-white rounded-full px-2 py-0.5 min-w-[20px] text-center">
                      {c.unreadCount}
                    </span>
                  )}
                </div>
              </div>
            </button>
          ))
        )}
      </div>
    </aside>
  );
}

function NewChatPicker({
  onPicked,
}: {
  onPicked: (conv: ConversationWithPeer) => void;
}) {
  const [search, setSearch] = useState("");
  const { data: users = [], isLoading } = useListUsers();
  const queryClient = useQueryClient();
  const { mutateAsync, isPending } = useCreateOrGetConversation();

  const filtered = users.filter((u: UserWithPresence) =>
    u.displayName.toLowerCase().includes(search.toLowerCase()),
  );

  const start = async (peer: UserWithPresence) => {
    const conv = await mutateAsync({ data: { peerUserId: peer.id } });
    await queryClient.invalidateQueries({
      queryKey: [`/api/conversations`],
    });
    onPicked(conv);
  };

  return (
    <div>
      <Input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search people"
        className="mb-3"
      />
      <div className="max-h-80 overflow-y-auto -mx-2">
        {isLoading ? (
          <div className="p-4 text-sm text-muted-foreground">Loading…</div>
        ) : filtered.length === 0 ? (
          <div className="p-4 text-sm text-muted-foreground">
            No other users yet. Invite someone to sign up!
          </div>
        ) : (
          filtered.map((u) => (
            <button
              key={u.id}
              type="button"
              disabled={isPending}
              onClick={() => start(u)}
              className="w-full text-left px-3 py-2 flex items-center gap-3 rounded-md hover:bg-muted disabled:opacity-50"
            >
              <div className="relative">
                <Avatar>
                  <AvatarImage src={u.avatarUrl ?? undefined} />
                  <AvatarFallback>
                    {u.displayName.slice(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                {u.online && (
                  <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-500 border-2 border-white" />
                )}
              </div>
              <div>
                <div className="font-medium">{u.displayName}</div>
                <div className="text-xs text-muted-foreground">
                  {u.online ? "Online" : "Offline"}
                </div>
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
