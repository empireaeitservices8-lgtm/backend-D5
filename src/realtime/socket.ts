import type { Server as HttpServer } from "node:http";
import { Server as SocketIOServer, type Socket } from "socket.io";

import { env } from "../config/env";
import { isAllowedCorsOrigin } from "../config/cors";
import { prisma } from "../config/database";
import { authService } from "../services/auth.service";
import { messageService } from "../services/message.service";
import { notificationService } from "../services/notification.service";
import type { AuthenticatedUser } from "../types/auth.types";
import {
  setRealtimeServer,
  registerOnlineSocket,
  unregisterOnlineSocket,
  isUserOnline,
  emitToUser,
} from "./emitter";

interface AuthedSocket extends Socket {
  data: {
    user?: AuthenticatedUser;
  };
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

async function authenticateSocketHandshake(
  socket: AuthedSocket
): Promise<AuthenticatedUser> {
  const authToken =
    typeof socket.handshake.auth?.token === "string"
      ? socket.handshake.auth.token.trim()
      : "";

  if (authToken) {
    return authService.validateSocketToken(authToken);
  }

  const cookies = parseCookies(socket.handshake.headers.cookie);
  const sessionCookie = cookies[env.COOKIE_NAME];
  if (sessionCookie) {
    return authService.validateSession(sessionCookie);
  }

  throw new Error("Authentication required for real-time connection.");
}

async function getAuthorizedPeerUserIds(userId: string): Promise<string[]> {
  const myMemberships = await prisma.conversationParticipant.findMany({
    where: { userId },
    select: { conversationId: true },
  });
  if (myMemberships.length === 0) return [];
  const convIds = myMemberships.map((m) => m.conversationId);
  const peers = await prisma.conversationParticipant.findMany({
    where: {
      conversationId: { in: convIds },
      userId: { not: userId },
    },
    select: { userId: true },
  });
  return Array.from(new Set(peers.map((p) => p.userId)));
}

async function verifyParticipantAndNotBlocked(
  userId: string,
  conversationId: string
): Promise<{ peerUserIds: string[] }> {
  const participants = await prisma.conversationParticipant.findMany({
    where: { conversationId },
    select: { userId: true },
  });
  if (!participants.some((p) => p.userId === userId)) {
    throw new Error("Not authorized for this conversation.");
  }
  const peerUserIds = participants
    .filter((p) => p.userId !== userId)
    .map((p) => p.userId);
  return { peerUserIds };
}

export function initSocketServer(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    path: "/socket.io",
    cors: {
      origin(origin, callback) {
        if (isAllowedCorsOrigin(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error("Not allowed by CORS."));
      },
      credentials: true,
    },
    transports: ["websocket", "polling"],
    pingInterval: 25000,
    pingTimeout: 20000,
  });

  setRealtimeServer(io);

  io.use(async (socket: AuthedSocket, next) => {
    try {
      const user = await authenticateSocketHandshake(socket);
      socket.data.user = user;
      next();
    } catch (err) {
      next(new Error(err instanceof Error ? err.message : "Unauthorized"));
    }
  });

  io.on("connection", (rawSocket) => {
    const socket = rawSocket as AuthedSocket;
    const user = socket.data.user;
    if (!user) {
      socket.disconnect(true);
      return;
    }

    // Register all event handlers synchronously BEFORE any async DB calls
    // so immediate post-connect emissions from clients are never missed.
    void socket.join(`user:${user.id}`);
    const becameOnline = registerOnlineSocket(user.id, socket.id);

    socket.on(
      "conversation:join",
      async (
        payload: { conversationId?: string },
        ack?: (res: { ok: boolean; error?: string }) => void
      ) => {
        try {
          const conversationId = payload?.conversationId?.trim();
          if (!conversationId) {
            ack?.({ ok: false, error: "Conversation ID required" });
            return;
          }
          await verifyParticipantAndNotBlocked(user.id, conversationId);
          await socket.join(`conv:${conversationId}`);
          ack?.({ ok: true });
        } catch (err) {
          ack?.({
            ok: false,
            error: err instanceof Error ? err.message : "Unauthorized",
          });
        }
      }
    );

    socket.on("conversation:leave", (payload: { conversationId?: string }) => {
      const conversationId = payload?.conversationId?.trim();
      if (conversationId) {
        void socket.leave(`conv:${conversationId}`);
      }
    });

    socket.on(
      "typing:start",
      async (payload: { conversationId?: string }) => {
        try {
          const conversationId = payload?.conversationId?.trim();
          if (!conversationId) return;
          const { peerUserIds } = await verifyParticipantAndNotBlocked(
            user.id,
            conversationId
          );
          if (peerUserIds.length > 0) {
            const block = await prisma.userBlock.findFirst({
              where: {
                OR: [
                  { blockerUserId: user.id, blockedUserId: { in: peerUserIds } },
                  { blockerUserId: { in: peerUserIds }, blockedUserId: user.id },
                ],
              },
              select: { id: true },
            });
            if (block) return;
          }
          for (const peerId of peerUserIds) {
            emitToUser(peerId, "typing:update", {
              conversationId,
              userId: user.id,
              isTyping: true,
            });
          }
        } catch {
          // ignore unauthorized typing events cleanly
        }
      }
    );

    socket.on("typing:stop", async (payload: { conversationId?: string }) => {
      try {
        const conversationId = payload?.conversationId?.trim();
        if (!conversationId) return;
        const { peerUserIds } = await verifyParticipantAndNotBlocked(
          user.id,
          conversationId
        );
        for (const peerId of peerUserIds) {
          emitToUser(peerId, "typing:update", {
            conversationId,
            userId: user.id,
            isTyping: false,
          });
        }
      } catch {
        // ignore unauthorized typing events cleanly
      }
    });

    socket.on(
      "message:send",
      async (
        payload: {
          conversationId?: string;
          content?: string;
          clientMessageId?: string;
        },
        ack?: (res: { ok: boolean; data?: unknown; error?: string }) => void
      ) => {
        try {
          if (user.role !== "JOB_SEEKER" && user.role !== "EMPLOYER") {
            throw new Error("Messaging is only available for candidates and employers.");
          }
          const conversationId = payload?.conversationId?.trim();
          if (!conversationId) {
            throw new Error("Conversation ID is required.");
          }
          const message = await messageService.sendMessage(
            user.id,
            conversationId,
            {
              content: payload.content ?? "",
              clientMessageId: payload.clientMessageId,
            }
          );
          ack?.({ ok: true, data: message });
        } catch (err) {
          ack?.({
            ok: false,
            error: err instanceof Error ? err.message : "Unable to send message.",
          });
        }
      }
    );

    socket.on(
      "conversation:read",
      async (
        payload: { conversationId?: string },
        ack?: (res: { ok: boolean; error?: string }) => void
      ) => {
        try {
          const conversationId = payload?.conversationId?.trim();
          if (!conversationId) {
            ack?.({ ok: false, error: "Conversation ID required" });
            return;
          }
          await messageService.markAsRead(user.id, conversationId);
          ack?.({ ok: true });
        } catch (err) {
          ack?.({
            ok: false,
            error: err instanceof Error ? err.message : "Unable to mark read",
          });
        }
      }
    );

    socket.on(
      "presence:query",
      async (
        payload: { userIds?: string[] },
        ack?: (res: {
          ok: boolean;
          statuses?: Record<string, { isOnline: boolean; lastSeenAt: string | null }>;
        }) => void
      ) => {
        try {
          const requested = Array.isArray(payload?.userIds)
            ? payload.userIds.slice(0, 50)
            : [];
          if (requested.length === 0) {
            ack?.({ ok: true, statuses: {} });
            return;
          }
          const allowedPeers = new Set(await getAuthorizedPeerUserIds(user.id));
          const allowedIds = requested.filter((id) => allowedPeers.has(id));
          const users =
            allowedIds.length > 0
              ? await prisma.user.findMany({
                  where: { id: { in: allowedIds }, status: "ACTIVE" },
                  select: { id: true, lastActiveAt: true },
                })
              : [];
          const statuses: Record<
            string,
            { isOnline: boolean; lastSeenAt: string | null }
          > = {};
          for (const u of users) {
            statuses[u.id] = {
              isOnline: isUserOnline(u.id),
              lastSeenAt: u.lastActiveAt ? u.lastActiveAt.toISOString() : null,
            };
          }
          ack?.({ ok: true, statuses });
        } catch {
          ack?.({ ok: false });
        }
      }
    );

    socket.on("disconnect", async () => {
      const becameOffline = unregisterOnlineSocket(user.id, socket.id);
      if (becameOffline) {
        const now = new Date();
        await prisma.user
          .update({
            where: { id: user.id },
            data: { lastActiveAt: now },
          })
          .catch(() => {});

        if (user.role === "JOB_SEEKER" || user.role === "EMPLOYER") {
          getAuthorizedPeerUserIds(user.id)
            .then((peerIds) => {
              for (const peerId of peerIds) {
                emitToUser(peerId, "presence:update", {
                  userId: user.id,
                  isOnline: false,
                  lastSeenAt: now.toISOString(),
                });
              }
            })
            .catch(() => {});
        }
      }
    });

    // Background presence + unread badge hydration
    void prisma.user
      .update({
        where: { id: user.id },
        data: { lastActiveAt: new Date() },
      })
      .catch(() => {});

    if (becameOnline && (user.role === "JOB_SEEKER" || user.role === "EMPLOYER")) {
      getAuthorizedPeerUserIds(user.id)
        .then((peerIds) => {
          for (const peerId of peerIds) {
            emitToUser(peerId, "presence:update", {
              userId: user.id,
              isOnline: true,
              lastSeenAt: new Date().toISOString(),
            });
          }
        })
        .catch(() => {});
    }

    notificationService
      .getUnreadCount(user.id)
      .then(({ unreadCount }) => {
        socket.emit("notification:unread_count", { unreadCount });
      })
      .catch(() => {});
  });

  return io;
}

