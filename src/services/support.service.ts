import { z } from "zod";
import { prisma } from "../config/database";
import type { Prisma } from "../generated/prisma/client";
import { AppError } from "../utils/AppError";
import { createNotification } from "./notification.service";
import { recordAuditLog } from "./audit.service";

const createPublicContactSchema = z.object({
  fullName: z.string().trim().min(2).max(150),
  email: z.string().trim().email().max(255),
  enquiryType: z.string().trim().min(2).max(100),
  subject: z.string().trim().min(3).max(255),
  message: z.string().trim().min(10).max(4000),
});

const createTicketSchema = z.object({
  category: z.string().trim().min(2).max(100),
  subject: z.string().trim().min(3).max(255),
  message: z.string().trim().min(10).max(4000),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
});

const replyTicketSchema = z.object({
  message: z.string().trim().min(1).max(4000),
});

const adminUpdateTicketSchema = z.object({
  status: z.enum(["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"]).optional(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(),
  assignedAdminId: z.string().uuid().nullable().optional(),
});

export const supportService = {
  async submitPublicContact(body: unknown, userId?: string) {
    const payload = createPublicContactSchema.parse(body);

    const user = userId
      ? await prisma.user.findUnique({
          where: { id: userId },
          select: { id: true, fullName: true, email: true },
        })
      : null;

    return prisma.supportTicket.create({
      data: {
        userId: user?.id ?? null,
        contactName: payload.fullName,
        contactEmail: payload.email.toLowerCase(),
        category: payload.enquiryType,
        subject: payload.subject,
        status: "OPEN",
        priority: "NORMAL",
        messages: {
          create: {
            senderUserId: user?.id ?? null,
            senderName: payload.fullName,
            message: payload.message,
            isAdminReply: false,
          },
        },
      },
      include: { messages: true },
    });
  },

  async createTicket(userId: string, body: unknown) {
    const payload = createTicketSchema.parse(body);
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, fullName: true, email: true },
    });
    if (!user) throw new AppError("User not found", 404);

    return prisma.supportTicket.create({
      data: {
        userId: user.id,
        contactName: user.fullName,
        contactEmail: user.email ?? "",
        category: payload.category,
        subject: payload.subject,
        priority: payload.priority,
        status: "OPEN",
        messages: {
          create: {
            senderUserId: user.id,
            senderName: user.fullName,
            message: payload.message,
            isAdminReply: false,
          },
        },
      },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });
  },

  async listUserTickets(userId: string) {
    return prisma.supportTicket.findMany({
      where: { userId },
      orderBy: { updatedAt: "desc" },
      include: {
        messages: { orderBy: { createdAt: "asc" } },
      },
    });
  },

  async getUserTicketById(userId: string, ticketId: string) {
    const ticket = await prisma.supportTicket.findFirst({
      where: { id: ticketId, userId },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });
    if (!ticket) throw new AppError("Support ticket not found", 404);
    return ticket;
  },

  async replyToUserTicket(userId: string, ticketId: string, body: unknown) {
    const { message } = replyTicketSchema.parse(body);
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, fullName: true },
    });
    if (!user) throw new AppError("User not found", 404);

    const ticket = await prisma.supportTicket.findFirst({
      where: { id: ticketId, userId },
    });
    if (!ticket) throw new AppError("Support ticket not found", 404);

    return prisma.$transaction(async (tx) => {
      await tx.supportTicketMessage.create({
        data: {
          ticketId: ticket.id,
          senderUserId: user.id,
          senderName: user.fullName,
          message,
          isAdminReply: false,
        },
      });

      return tx.supportTicket.update({
        where: { id: ticket.id },
        data: {
          status: ticket.status === "RESOLVED" ? "OPEN" : ticket.status,
        },
        include: { messages: { orderBy: { createdAt: "asc" } } },
      });
    });
  },

  // Admin methods
  async listAdminTickets(query: { status?: string; search?: string; page?: number; limit?: number }) {
    const page = Number(query.page) || 1;
    const limit = Math.min(Number(query.limit) || 20, 50);

    const where: Prisma.SupportTicketWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { subject: { contains: query.search } },
              { contactName: { contains: query.search } },
              { contactEmail: { contains: query.search } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.supportTicket.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          messages: { orderBy: { createdAt: "asc" } },
          assignedAdmin: { select: { id: true, fullName: true } },
        },
      }),
      prisma.supportTicket.count({ where }),
    ]);

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async adminReplyTicket(adminUserId: string, ticketId: string, body: unknown) {
    const { message } = replyTicketSchema.parse(body);
    const admin = await prisma.user.findUnique({
      where: { id: adminUserId },
      select: { id: true, fullName: true },
    });
    if (!admin) throw new AppError("Admin not found", 404);

    return prisma.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.findUnique({
        where: { id: ticketId },
        include: { user: { select: { id: true, role: true } } },
      });
      if (!ticket) throw new AppError("Ticket not found", 404);

      await tx.supportTicketMessage.create({
        data: {
          ticketId: ticket.id,
          senderUserId: admin.id,
          senderName: admin.fullName,
          message,
          isAdminReply: true,
        },
      });

      const updated = await tx.supportTicket.update({
        where: { id: ticket.id },
        data: {
          status: ticket.status === "OPEN" ? "IN_PROGRESS" : ticket.status,
          assignedAdminId: ticket.assignedAdminId ?? admin.id,
        },
        include: { messages: { orderBy: { createdAt: "asc" } } },
      });

      if (ticket.user) {
        await createNotification(tx, {
          userId: ticket.user.id,
          type: "SUPPORT_TICKET",
          title: "Support Ticket Reply",
          message: `Support replied to "${ticket.subject}".`,
          link:
            ticket.user.role === "EMPLOYER"
              ? "/employer/settings"
              : "/job-seeker/settings",
          entityType: "SupportTicket",
          entityId: ticket.id,
        });
      }

      return updated;
    });
  },

  async adminUpdateTicket(adminUserId: string, ticketId: string, body: unknown) {
    const payload = adminUpdateTicketSchema.parse(body);

    return prisma.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.findUnique({
        where: { id: ticketId },
      });
      if (!ticket) throw new AppError("Ticket not found", 404);

      const updated = await tx.supportTicket.update({
        where: { id: ticket.id },
        data: {
          ...(payload.status ? { status: payload.status } : {}),
          ...(payload.priority ? { priority: payload.priority } : {}),
          ...(payload.assignedAdminId !== undefined
            ? { assignedAdminId: payload.assignedAdminId }
            : {}),
        },
        include: { messages: { orderBy: { createdAt: "asc" } } },
      });

      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: "SUPPORT_TICKET_UPDATED",
        entityType: "SupportTicket",
        entityId: ticket.id,
        metadata: payload,
      });

      return updated;
    });
  },
};

