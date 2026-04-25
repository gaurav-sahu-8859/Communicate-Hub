import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import { createClerkClient, verifyToken } from "@clerk/express";
import { authenticateClerkId } from "./auth";
import { presence } from "./presence";
import { logger } from "./logger";

let io: Server | null = null;

export function getIo(): Server | null {
  return io;
}

const clerk = createClerkClient({
  secretKey: process.env["CLERK_SECRET_KEY"],
});

export function initSocketServer(httpServer: HttpServer): Server {
  io = new Server(httpServer, {
    path: "/socket.io",
    cors: { origin: true, credentials: true },
  });

  io.use(async (socket: Socket, next) => {
    try {
      const token = socket.handshake.auth?.["token"] as string | undefined;
      if (!token) {
        return next(new Error("Missing auth token"));
      }
      const payload = await verifyToken(token, {
        secretKey: process.env["CLERK_SECRET_KEY"]!,
      });
      const clerkUserId = payload.sub;
      if (!clerkUserId) return next(new Error("Invalid token"));

      const user = await authenticateClerkId(clerkUserId);
      socket.data["userId"] = user.id;
      socket.data["clerkUserId"] = clerkUserId;
      next();
    } catch (err) {
      logger.warn({ err }, "Socket auth failed");
      next(new Error("Unauthorized"));
    }
  });

  io.on("connection", (socket: Socket) => {
    const userId = socket.data["userId"] as string | undefined;
    if (!userId) {
      socket.disconnect(true);
      return;
    }

    void socket.join(`user:${userId}`);
    const cameOnline = presence.connect(userId);
    if (cameOnline) {
      io!.emit("presence:update", {
        userId,
        online: true,
        lastSeenAt: null,
      });
    }

    socket.on("typing", (payload: { conversationId: string; typing: boolean }) => {
      if (!payload || typeof payload.conversationId !== "string") return;
      socket.broadcast.emit("typing", {
        conversationId: payload.conversationId,
        userId,
        typing: !!payload.typing,
      });
    });

    // ── WebRTC signaling for 1:1 voice calls ─────────────────────────────
    socket.on(
      "call:invite",
      (payload: { toUserId: string; callId: string }) => {
        if (!payload?.toUserId || !payload?.callId) return;
        io!.to(`user:${payload.toUserId}`).emit("call:invite", {
          callId: payload.callId,
          fromUserId: userId,
        });
      },
    );

    socket.on(
      "call:accept",
      (payload: { toUserId: string; callId: string }) => {
        if (!payload?.toUserId || !payload?.callId) return;
        io!.to(`user:${payload.toUserId}`).emit("call:accept", {
          callId: payload.callId,
          fromUserId: userId,
        });
      },
    );

    socket.on(
      "call:reject",
      (payload: { toUserId: string; callId: string; reason?: string }) => {
        if (!payload?.toUserId || !payload?.callId) return;
        io!.to(`user:${payload.toUserId}`).emit("call:reject", {
          callId: payload.callId,
          fromUserId: userId,
          reason: payload.reason ?? "rejected",
        });
      },
    );

    socket.on(
      "call:end",
      (payload: { toUserId: string; callId: string }) => {
        if (!payload?.toUserId || !payload?.callId) return;
        io!.to(`user:${payload.toUserId}`).emit("call:end", {
          callId: payload.callId,
          fromUserId: userId,
        });
      },
    );

    socket.on(
      "call:signal",
      (payload: {
        toUserId: string;
        callId: string;
        data: { sdp?: unknown; ice?: unknown };
      }) => {
        if (!payload?.toUserId || !payload?.callId || !payload?.data) return;
        io!.to(`user:${payload.toUserId}`).emit("call:signal", {
          callId: payload.callId,
          fromUserId: userId,
          data: payload.data,
        });
      },
    );

    socket.on("disconnect", () => {
      const wentOffline = presence.disconnect(userId);
      if (wentOffline) {
        io!.emit("presence:update", {
          userId,
          online: false,
          lastSeenAt: presence.getLastSeen(userId),
        });
      }
    });
  });

  return io;
}

// Touch clerk to satisfy the linter; the import is required so the SDK is bundled.
void clerk;
