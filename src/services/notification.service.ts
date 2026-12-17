import { z } from "zod";
import { prisma } from "../config/database";
import {
  Prisma,
  type NotificationType,
} from "../generated/prisma/client";
import { AppError } from "../utils/AppError";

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
  return db.notification.create({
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

    return prisma.notification.update({
      where: { id: existing.id },
      data: { isRead: true, readAt: new Date() },
    });
  },

  async markAllAsRead(userId: string) {
    const result = await prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });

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

