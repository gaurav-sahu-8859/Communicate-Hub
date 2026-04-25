import { Router, type IRouter } from "express";
import { sql } from "drizzle-orm";
import { db, usersTable } from "@workspace/db";
import { GetMeResponse, ListUsersResponse } from "@workspace/api-zod";
import { requireAuth } from "../lib/auth";
import { presence } from "../lib/presence";

const router: IRouter = Router();

router.get("/me", requireAuth, async (req, res): Promise<void> => {
  res.json(GetMeResponse.parse(req.appUser));
});

router.get("/users", requireAuth, async (req, res): Promise<void> => {
  const me = req.appUser!;
  const all = await db
    .select()
    .from(usersTable)
    .where(sql`${usersTable.id} <> ${me.id}`)
    .orderBy(usersTable.displayName);

  const decorated = all.map((u) => ({
    ...u,
    online: presence.isOnline(u.id),
    lastSeenAt: presence.getLastSeen(u.id) ?? u.lastSeenAt ?? null,
  }));

  res.json(ListUsersResponse.parse(decorated));
});

export default router;
