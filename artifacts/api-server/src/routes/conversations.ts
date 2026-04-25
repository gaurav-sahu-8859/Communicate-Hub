import { Router, type IRouter } from "express";
import { asc, eq } from "drizzle-orm";
import { db, messagesTable, usersTable } from "@workspace/db";
import {
  CreateOrGetConversationBody,
  CreateOrGetConversationResponse,
  ListConversationsResponse,
  ListMessagesResponse,
  SendMessageBody,
  SendMessageResponse,
} from "@workspace/api-zod";
import { requireAuth } from "../lib/auth";
import { presence } from "../lib/presence";
import {
  getOrCreateConversation,
  insertMessage,
  isConversationMember,
  listConversationsForUser,
  getConversationPeer,
  markConversationRead,
} from "../lib/conversations";
import { getIo } from "../lib/socket";

const router: IRouter = Router();

router.get("/conversations", requireAuth, async (req, res): Promise<void> => {
  const me = req.appUser!;
  const items = await listConversationsForUser(me.id);
  const payload = items.map((c) => ({
    id: c.id,
    peer: {
      ...c.peer,
      online: presence.isOnline(c.peer.id),
      lastSeenAt: presence.getLastSeen(c.peer.id) ?? c.peer.lastSeenAt ?? null,
    },
    lastMessage: c.lastMessage,
    unreadCount: c.unreadCount,
    updatedAt: c.updatedAt,
  }));
  res.json(ListConversationsResponse.parse(payload));
});

router.post("/conversations", requireAuth, async (req, res): Promise<void> => {
  const me = req.appUser!;
  const parsed = CreateOrGetConversationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  if (parsed.data.peerUserId === me.id) {
    res.status(400).json({ error: "Cannot start a conversation with yourself" });
    return;
  }

  const [peer] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, parsed.data.peerUserId))
    .limit(1);

  if (!peer) {
    res.status(404).json({ error: "Peer not found" });
    return;
  }

  const conversation = await getOrCreateConversation(me.id, peer.id);

  const [last] = await db
    .select()
    .from(messagesTable)
    .where(eq(messagesTable.conversationId, conversation.id))
    .orderBy(asc(messagesTable.createdAt))
    .limit(1);

  const payload = {
    id: conversation.id,
    peer: {
      ...peer,
      online: presence.isOnline(peer.id),
      lastSeenAt: presence.getLastSeen(peer.id) ?? peer.lastSeenAt ?? null,
    },
    lastMessage: last ?? null,
    unreadCount: 0,
    updatedAt: new Date(),
  };

  res.json(CreateOrGetConversationResponse.parse(payload));
});

router.get(
  "/conversations/:conversationId/messages",
  requireAuth,
  async (req, res): Promise<void> => {
    const me = req.appUser!;
    const conversationId = Array.isArray(req.params.conversationId)
      ? req.params.conversationId[0]!
      : req.params.conversationId!;

    if (!(await isConversationMember(conversationId, me.id))) {
      res.status(403).json({ error: "Not a member of this conversation" });
      return;
    }

    const messages = await db
      .select()
      .from(messagesTable)
      .where(eq(messagesTable.conversationId, conversationId))
      .orderBy(asc(messagesTable.createdAt));

    await markConversationRead(conversationId, me.id);

    res.json(ListMessagesResponse.parse(messages));
  },
);

router.post(
  "/conversations/:conversationId/messages",
  requireAuth,
  async (req, res): Promise<void> => {
    const me = req.appUser!;
    const conversationId = Array.isArray(req.params.conversationId)
      ? req.params.conversationId[0]!
      : req.params.conversationId!;

    if (!(await isConversationMember(conversationId, me.id))) {
      res.status(403).json({ error: "Not a member of this conversation" });
      return;
    }

    const parsed = SendMessageBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }

    const message = await insertMessage(conversationId, me.id, parsed.data.body);
    const responsePayload = SendMessageResponse.parse(message);

    const peer = await getConversationPeer(conversationId, me.id);
    const io = getIo();
    if (io) {
      io.to(`user:${me.id}`).emit("message:new", responsePayload);
      if (peer) {
        io.to(`user:${peer.id}`).emit("message:new", responsePayload);
      }
    }

    res.json(responsePayload);
  },
);

export default router;
