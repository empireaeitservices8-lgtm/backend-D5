import { z } from "zod";
import { prisma } from "../config/database";
import {
  Prisma,
  type NotificationType,
} from "../generated/prisma/client";
import { AppError } from "../utils/AppError";
import { emitToUser } from "../realtime/emitter";

export const notificationQuerySchema = z.object({
  unreadOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const notificationPreferenceSchema = z.object({
  applicationUpdates: z.boolean().optional(),
  interviewAlerts: z.boolean().optional(),
  jobInvitations: z.boolean().optional(),
  messages: z.boolean().optional(),
  networkUpdates: z.boolean().optional(),
  eventCourseUpdates: z.boolean().optional(),
  marketingEmails: z.boolean().optional(),
});

type DbClient = Prisma.TransactionClient | typeof prisma;

export interface CreateNotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  link?: string;
  entityType?: string;
  entityId?: string;
}

export async function createNotification(
  db: DbClient,
  input: CreateNotificationInput
) {
  const dedupeMs = input.type === "NEW_MESSAGE" ? 3_000 : 30_000;
  const recentDuplicate = await db.notification.findFirst({
    where: {
      userId: input.userId,
      type: input.type,
      title: input.title,
      message: input.message,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      createdAt: { gte: new Date(Date.now() - dedupeMs) },
    },
    orderBy: { createdAt: "desc" },
  });

  if (recentDuplicate) {
    return recentDuplicate;
  }

  const created = await db.notification.create({
    data: {
      userId: input.userId,
      type: input.type,
      title: input.title,
      message: input.message,
      link: input.link ?? null,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
    },
  });

  setTimeout(() => {
    emitToUser(input.userId, "notification:new", {
      id: created.id,
      type: created.type,
      title: created.title,
      message: created.message,
      link: created.link,
      entityType: created.entityType,
      entityId: created.entityId,
      isRead: created.isRead,
      readAt: created.readAt ? created.readAt.toISOString() : null,
      createdAt: created.createdAt.toISOString(),
    });
    prisma.notification
      .count({ where: { userId: input.userId, isRead: false } })
      .then((unreadCount) => {
        emitToUser(input.userId, "notification:unread_count", { unreadCount });
      })
      .catch(() => {});
  }, 25);

  return created;
}

export const notificationService = {
  async listNotifications(userId: string, query: unknown) {
    const { unreadOnly, page, limit } =
      notificationQuerySchema.parse(query);

    const where: Prisma.NotificationWhereInput = {
      userId,
      ...(unreadOnly ? { isRead: false } : {}),
    };

    const [items, total, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.notification.count({ where }),
      prisma.notification.count({
        where: { userId, isRead: false },
      }),
    ]);

    return {
      items,
      total,
      unreadCount,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async getUnreadCount(userId: string) {
    const unreadCount = await prisma.notification.count({
      where: { userId, isRead: false },
    });
    return { unreadCount };
  },

  async markAsRead(userId: string, notificationId: string) {
    const existing = await prisma.notification.findFirst({
      where: { id: notificationId, userId },
    });

    if (!existing) {
      throw new AppError("Notification not found", 404);
    }

    if (existing.isRead) {
      return existing;
    }

    const updated = await prisma.notification.update({
      where: { id: existing.id },
      data: { isRead: true, readAt: new Date() },
    });

    prisma.notification
      .count({ where: { userId, isRead: false } })
      .then((unreadCount) => {
        emitToUser(userId, "notification:unread_count", { unreadCount });
      })
      .catch(() => {});

    return updated;
  },

  async markAllAsRead(userId: string) {
    const result = await prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });

    emitToUser(userId, "notification:unread_count", { unreadCount: 0 });

    return { updatedCount: result.count };
  },

  async getPreferences(userId: string) {
    let pref = await prisma.notificationPreference.findUnique({
      where: { userId },
    });

    if (!pref) {
      pref = await prisma.notificationPreference.create({
        data: { userId },
      });
    }

    return pref;
  },

  async updatePreferences(userId: string, payload: unknown) {
    const parsed = notificationPreferenceSchema.parse(payload);

    return prisma.notificationPreference.upsert({
      where: { userId },
      create: {
        userId,
        ...parsed,
      },
      update: parsed,
    });
  },
};

