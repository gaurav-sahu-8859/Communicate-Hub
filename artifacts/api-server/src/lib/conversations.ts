import { and, desc, eq, sql } from "drizzle-orm";
import {
  db,
  conversationsTable,
  conversationMembersTable,
  messagesTable,
  usersTable,
  type User,
} from "@workspace/db";

function pairKey(a: string, b: string): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

export async function getOrCreateConversation(
  userIdA: string,
  userIdB: string,
): Promise<{ id: string }> {
  const key = pairKey(userIdA, userIdB);

  const existing = await db
    .select({ id: conversationsTable.id })
    .from(conversationsTable)
    .where(eq(conversationsTable.pairKey, key))
    .limit(1);

  if (existing[0]) return existing[0];

  const [conversation] = await db
    .insert(conversationsTable)
    .values({ pairKey: key })
    .returning({ id: conversationsTable.id });

  await db.insert(conversationMembersTable).values([
    { conversationId: conversation!.id, userId: userIdA },
    { conversationId: conversation!.id, userId: userIdB },
  ]);

  return conversation!;
}

export async function isConversationMember(
  conversationId: string,
  userId: string,
): Promise<boolean> {
  const rows = await db
    .select({ userId: conversationMembersTable.userId })
    .from(conversationMembersTable)
    .where(
      and(
        eq(conversationMembersTable.conversationId, conversationId),
        eq(conversationMembersTable.userId, userId),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

export async function getConversationPeer(
  conversationId: string,
  userId: string,
): Promise<User | null> {
  const rows = await db
    .select()
    .from(conversationMembersTable)
    .innerJoin(usersTable, eq(conversationMembersTable.userId, usersTable.id))
    .where(
      and(
        eq(conversationMembersTable.conversationId, conversationId),
        sql`${conversationMembersTable.userId} <> ${userId}`,
      ),
    )
    .limit(1);
  return rows[0]?.users ?? null;
}

export async function listConversationsForUser(userId: string): Promise<
  Array<{
    id: string;
    peer: User;
    lastMessage: typeof messagesTable.$inferSelect | null;
    unreadCount: number;
    updatedAt: Date;
  }>
> {
  const myMemberships = await db
    .select({
      conversationId: conversationMembersTable.conversationId,
      unreadCount: conversationMembersTable.unreadCount,
      updatedAt: conversationsTable.updatedAt,
    })
    .from(conversationMembersTable)
    .innerJoin(
      conversationsTable,
      eq(conversationsTable.id, conversationMembersTable.conversationId),
    )
    .where(eq(conversationMembersTable.userId, userId))
    .orderBy(desc(conversationsTable.updatedAt));

  const result: Array<{
    id: string;
    peer: User;
    lastMessage: typeof messagesTable.$inferSelect | null;
    unreadCount: number;
    updatedAt: Date;
  }> = [];

  for (const m of myMemberships) {
    const peer = await getConversationPeer(m.conversationId, userId);
    if (!peer) continue;
    const [last] = await db
      .select()
      .from(messagesTable)
      .where(eq(messagesTable.conversationId, m.conversationId))
      .orderBy(desc(messagesTable.createdAt))
      .limit(1);
    result.push({
      id: m.conversationId,
      peer,
      lastMessage: last ?? null,
      unreadCount: m.unreadCount,
      updatedAt: m.updatedAt,
    });
  }

  return result;
}

export async function insertMessage(
  conversationId: string,
  senderId: string,
  body: string,
): Promise<typeof messagesTable.$inferSelect> {
  const [message] = await db
    .insert(messagesTable)
    .values({ conversationId, senderId, body })
    .returning();

  await db
    .update(conversationsTable)
    .set({ updatedAt: new Date() })
    .where(eq(conversationsTable.id, conversationId));

  await db
    .update(conversationMembersTable)
    .set({ unreadCount: sql`${conversationMembersTable.unreadCount} + 1` })
    .where(
      and(
        eq(conversationMembersTable.conversationId, conversationId),
        sql`${conversationMembersTable.userId} <> ${senderId}`,
      ),
    );

  return message!;
}

export async function markConversationRead(
  conversationId: string,
  userId: string,
): Promise<void> {
  await db
    .update(conversationMembersTable)
    .set({ unreadCount: 0, lastReadAt: new Date() })
    .where(
      and(
        eq(conversationMembersTable.conversationId, conversationId),
        eq(conversationMembersTable.userId, userId),
      ),
    );
}
