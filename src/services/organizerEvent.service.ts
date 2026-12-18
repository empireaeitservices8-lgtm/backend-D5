import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "../config/database";
import {
  type EventMode,
  type EventType,
  type Prisma,
} from "../generated/prisma/client";
import { AppError } from "../utils/AppError";
import { optimizeAndUploadImage } from "../utils/cloudinaryUpload";
import { createNotification } from "./notification.service";

const EVENT_CATEGORIES = [
  "CONFERENCE",
  "WORKSHOP",
  "WEBINAR",
  "COURSE",
  "JOB_FAIR",
  "HEALTH_FAIR",
  "SHORT_COURSE",
] as const;

const createEventSchema = z.object({
  title: z.string().trim().min(4, "Title must be at least 4 characters").max(255),
  description: z.string().trim().min(15, "Description must be at least 15 characters").max(5000),
  category: z.enum(EVENT_CATEGORIES),
  mode: z.enum(["ONLINE", "OFFLINE", "HYBRID"]),
  startDate: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Valid start date required"),
  endDate: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v && v.trim() ? v.trim() : null)),
  registrationDeadline: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v && v.trim() ? v.trim() : null)),
  location: z.string().trim().min(2, "Venue or online location required").max(255),
  meetingLink: z
    .string()
    .trim()
    .max(500)
    .optional()
    .nullable()
    .transform((v) => (v && v.trim() ? v.trim() : null)),
  duration: z.string().trim().min(1, "Duration is required").max(100),
  price: z.coerce.number().min(0, "Price cannot be negative").default(0),
  currency: z.string().trim().length(3).default("INR"),
  capacity: z
    .union([z.coerce.number().int().min(1, "Capacity must be at least 1"), z.null(), z.literal("")])
    .optional()
    .transform((v) => (v === "" || v === undefined ? null : v)),
  certificateProvided: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .optional()
    .transform((v) => v === true || v === "true"),
  bannerImage: z.string().trim().max(1000).optional().nullable(),
  submitNow: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .optional()
    .transform((v) => v === true || v === "true"),
});

const updateEventSchema = createEventSchema.partial();

const createCourseSchema = z.object({
  title: z.string().trim().min(4).max(255),
  category: z.string().trim().min(2).max(150),
  instructorName: z.string().trim().min(2).max(150),
  description: z.string().trim().min(15).max(5000),
  duration: z.string().trim().min(1).max(100),
  mode: z.enum(["ONLINE", "OFFLINE", "HYBRID"]).default("ONLINE"),
  price: z.coerce.number().min(0).default(0),
  currency: z.string().trim().length(3).default("INR"),
  certificateProvided: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .optional()
    .transform((v) => v === true || v === "true"),
  bannerImage: z.string().trim().max(1000).optional().nullable(),
  submitNow: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .optional()
    .transform((v) => v === true || v === "true"),
});

const updateCourseSchema = createCourseSchema.partial();

function validateEventDatesAndCapacity(input: {
  startDate: string;
  endDate?: string | null;
  registrationDeadline?: string | null;
  mode: "ONLINE" | "OFFLINE" | "HYBRID";
  location: string;
  meetingLink?: string | null;
  capacity?: number | null;
}) {
  const startAt = new Date(input.startDate);
  if (Number.isNaN(startAt.getTime()) || startAt.getTime() <= Date.now()) {
    throw new AppError("Event start date and time must be in the future.", 400);
  }

  const endAt = input.endDate ? new Date(input.endDate) : null;
  if (endAt && (Number.isNaN(endAt.getTime()) || endAt.getTime() <= startAt.getTime())) {
    throw new AppError("Event end date and time must be after the start date and time.", 400);
  }

  const deadlineAt = input.registrationDeadline
    ? new Date(input.registrationDeadline)
    : startAt;
  if (
    Number.isNaN(deadlineAt.getTime()) ||
    deadlineAt.getTime() <= Date.now() ||
    deadlineAt.getTime() > startAt.getTime()
  ) {
    throw new AppError(
      "Registration deadline must be in the future and on or before event start time.",
      400
    );
  }

  if (input.capacity !== null && input.capacity !== undefined && input.capacity < 1) {
    throw new AppError("Participant capacity must be at least 1.", 400);
  }

  if (
    (input.mode === "ONLINE" || input.mode === "HYBRID") &&
    input.meetingLink &&
    !/^https?:\/\//i.test(input.meetingLink)
  ) {
    throw new AppError("Online meeting link must be a valid HTTP/HTTPS URL.", 400);
  }

  if (input.mode === "OFFLINE" && (!input.location || input.location.trim().length < 2)) {
    throw new AppError("Venue location is required for offline events.", 400);
  }

  return { startAt, endAt, deadlineAt };
}

async function getVerifiedOrganizer(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      role: true,
      status: true,
      fullName: true,
      employerProfile: {
        select: {
          id: true,
          organizationName: true,
          verificationStatus: true,
        },
      },
    },
  });

  if (!user || user.status !== "ACTIVE" || user.role !== "EMPLOYER" || !user.employerProfile) {
    throw new AppError("Active employer account required.", 403);
  }

  if (user.employerProfile.verificationStatus !== "VERIFIED") {
    throw new AppError(
      "Only verified employer organizations can submit events or courses.",
      403
    );
  }

  return {
    userId: user.id,
    organizerName: user.employerProfile.organizationName || user.fullName,
  };
}

async function notifyAdminsEventOrCourse(
  tx: Prisma.TransactionClient,
  kind: "Event" | "Course",
  title: string,
  organizerName: string,
  entityId: string
) {
  const admins = await tx.user.findMany({
    where: { role: "ADMIN", status: "ACTIVE" },
    select: { id: true },
  });
  for (const admin of admins) {
    await createNotification(tx, {
      userId: admin.id,
      type: "SYSTEM",
      title: `New ${kind} Pending Approval`,
      message: `${organizerName} submitted "${title}" for review.`,
      link: kind === "Event" ? "/admin/events" : "/admin/courses",
      entityType: kind,
      entityId,
    });
  }
}

export const organizerEventService = {
  async listMyEvents(userId: string) {
    await getVerifiedOrganizer(userId);
    const rows = await prisma.event.findMany({
      where: { organizerUserId: userId },
      orderBy: [{ createdAt: "desc" }],
      include: {
        _count: {
          select: {
            registrations: { where: { status: { not: "CANCELLED" } } },
          },
        },
      },
    });
    return rows.map((e) => ({
      ...e,
      price: Number(e.price),
      registrationsCount: e._count.registrations,
      startDate: e.startDate.toISOString(),
      endDate: e.endDate?.toISOString() ?? null,
      registrationDeadline: e.registrationDeadline?.toISOString() ?? null,
      submittedAt: e.submittedAt?.toISOString() ?? null,
      reviewedAt: e.reviewedAt?.toISOString() ?? null,
    }));
  },

  async createEventSubmission(
    userId: string,
    body: unknown,
    file?: Express.Multer.File
  ) {
    const org = await getVerifiedOrganizer(userId);
    const payload = createEventSchema.parse(body);
    const { startAt, endAt, deadlineAt } = validateEventDatesAndCapacity(payload);

    let bannerImage = payload.bannerImage || null;
    if (file?.buffer?.length) {
      bannerImage = await optimizeAndUploadImage({
        buffer: file.buffer,
        publicId: `d5-connect/event-banners/${userId}/${randomUUID()}`,
        width: 1400,
        height: 800,
      });
    }

    const status = payload.submitNow ? "PENDING_APPROVAL" : "DRAFT";
    const now = new Date();

    const created = await prisma.$transaction(async (tx) => {
      const ev = await tx.event.create({
        data: {
          organizerUserId: org.userId,
          organizer: org.organizerName,
          title: payload.title,
          description: payload.description,
          category: payload.category as EventType,
          mode: payload.mode as EventMode,
          status,
          startDate: startAt,
          endDate: endAt,
          registrationDeadline: deadlineAt,
          location: payload.location,
          meetingLink: payload.meetingLink,
          duration: payload.duration,
          price: payload.price,
          currency: payload.currency,
          capacity: payload.capacity ?? null,
          certificateProvided: payload.certificateProvided ?? false,
          bannerImage,
          isFeatured: false,
          submittedAt: payload.submitNow ? now : null,
        },
      });

      if (payload.submitNow) {
        await notifyAdminsEventOrCourse(tx, "Event", ev.title, org.organizerName, ev.id);
      }
      return ev;
    });

    return {
      ...created,
      price: Number(created.price),
      startDate: created.startDate.toISOString(),
      endDate: created.endDate?.toISOString() ?? null,
      registrationDeadline: created.registrationDeadline?.toISOString() ?? null,
    };
  },

  async updateEventSubmission(
    userId: string,
    eventId: string,
    body: unknown,
    file?: Express.Multer.File
  ) {
    const org = await getVerifiedOrganizer(userId);
    const payload = updateEventSchema.parse(body);

    const existing = await prisma.event.findFirst({
      where: { id: eventId, organizerUserId: userId },
    });
    if (!existing) {
      throw new AppError("Event submission not found", 404);
    }
    if (existing.status !== "DRAFT" && existing.status !== "REJECTED") {
      throw new AppError(
        "Only draft or rejected event submissions can be edited.",
        400
      );
    }

    const { startAt, endAt, deadlineAt } = validateEventDatesAndCapacity({
      startDate: payload.startDate ?? existing.startDate.toISOString(),
      endDate:
        payload.endDate !== undefined
          ? payload.endDate
          : existing.endDate?.toISOString() ?? null,
      registrationDeadline:
        payload.registrationDeadline !== undefined
          ? payload.registrationDeadline
          : existing.registrationDeadline?.toISOString() ?? null,
      mode: (payload.mode ?? existing.mode) as "ONLINE" | "OFFLINE" | "HYBRID",
      location: payload.location ?? existing.location,
      meetingLink:
        payload.meetingLink !== undefined ? payload.meetingLink : existing.meetingLink,
      capacity:
        payload.capacity !== undefined ? payload.capacity : existing.capacity,
    });

    let bannerImage: string | null | undefined = payload.bannerImage;
    if (file?.buffer?.length) {
      bannerImage = await optimizeAndUploadImage({
        buffer: file.buffer,
        publicId: `d5-connect/event-banners/${userId}/${randomUUID()}`,
        width: 1400,
        height: 800,
      });
    }

    const nextStatus = payload.submitNow ? "PENDING_APPROVAL" : existing.status;
    const now = new Date();

    const updated = await prisma.$transaction(async (tx) => {
      const ev = await tx.event.update({
        where: { id: existing.id },
        data: {
          ...(payload.title !== undefined ? { title: payload.title } : {}),
          ...(payload.description !== undefined ? { description: payload.description } : {}),
          ...(payload.category !== undefined ? { category: payload.category as EventType } : {}),
          ...(payload.mode !== undefined ? { mode: payload.mode as EventMode } : {}),
          startDate: startAt,
          endDate: endAt,
          registrationDeadline: deadlineAt,
          ...(payload.location !== undefined ? { location: payload.location } : {}),
          ...(payload.meetingLink !== undefined ? { meetingLink: payload.meetingLink } : {}),
          ...(payload.duration !== undefined ? { duration: payload.duration } : {}),
          ...(payload.price !== undefined ? { price: payload.price } : {}),
          ...(payload.capacity !== undefined ? { capacity: payload.capacity } : {}),
          ...(payload.certificateProvided !== undefined
            ? { certificateProvided: payload.certificateProvided }
            : {}),
          ...(bannerImage !== undefined ? { bannerImage } : {}),
          status: nextStatus,
          ...(payload.submitNow ? { submittedAt: now, rejectionReason: null } : {}),
        },
      });

      if (payload.submitNow) {
        await notifyAdminsEventOrCourse(tx, "Event", ev.title, org.organizerName, ev.id);
      }
      return ev;
    });

    return { ...updated, price: Number(updated.price) };
  },

  async submitEventForApproval(userId: string, eventId: string) {
    const org = await getVerifiedOrganizer(userId);
    const existing = await prisma.event.findFirst({
      where: { id: eventId, organizerUserId: userId },
    });
    if (!existing) throw new AppError("Event not found", 404);
    if (existing.status !== "DRAFT" && existing.status !== "REJECTED") {
      throw new AppError("Event is already submitted or published.", 400);
    }

    validateEventDatesAndCapacity({
      startDate: existing.startDate.toISOString(),
      endDate: existing.endDate?.toISOString() ?? null,
      registrationDeadline: existing.registrationDeadline?.toISOString() ?? null,
      mode: existing.mode,
      location: existing.location,
      meetingLink: existing.meetingLink,
      capacity: existing.capacity,
    });

    return prisma.$transaction(async (tx) => {
      const updated = await tx.event.update({
        where: { id: existing.id },
        data: {
          status: "PENDING_APPROVAL",
          submittedAt: new Date(),
          rejectionReason: null,
        },
      });
      await notifyAdminsEventOrCourse(tx, "Event", updated.title, org.organizerName, updated.id);
      return { ...updated, price: Number(updated.price) };
    });
  },

  async cancelMyEvent(userId: string, eventId: string, reason?: string) {
    await getVerifiedOrganizer(userId);
    const existing = await prisma.event.findFirst({
      where: { id: eventId, organizerUserId: userId },
      include: {
        registrations: {
          where: { status: "REGISTERED" },
          select: { userId: true },
        },
      },
    });
    if (!existing) throw new AppError("Event not found", 404);
    if (existing.status === "CANCELLED" || existing.status === "ARCHIVED") {
      throw new AppError("Event is already cancelled or archived.", 400);
    }

    const cancelReason = reason?.trim() || "Cancelled by organizer";

    return prisma.$transaction(async (tx) => {
      const updated = await tx.event.update({
        where: { id: existing.id },
        data: {
          status: "CANCELLED",
          cancellationReason: cancelReason,
          cancelledAt: new Date(),
        },
      });

      for (const reg of existing.registrations) {
        const logged = await tx.eventReminderLog.findUnique({
          where: {
            eventId_userId_reminderType: {
              eventId: existing.id,
              userId: reg.userId,
              reminderType: "EVENT_CANCELLED",
            },
          },
        });
        if (!logged) {
          await tx.eventReminderLog.create({
            data: {
              eventId: existing.id,
              userId: reg.userId,
              reminderType: "EVENT_CANCELLED",
            },
          });
          await createNotification(tx, {
            userId: reg.userId,
            type: "EVENT_REGISTRATION",
            title: "Event Cancelled",
            message: `"${existing.title}" has been cancelled. Reason: ${cancelReason}`,
            link: "/job-seeker/events",
            entityType: "Event",
            entityId: existing.id,
          });
        }
      }

      return { ...updated, price: Number(updated.price) };
    });
  },

  async listMyEventRegistrations(userId: string, eventId: string) {
    await getVerifiedOrganizer(userId);
    const event = await prisma.event.findFirst({
      where: { id: eventId, organizerUserId: userId },
      select: { id: true },
    });
    if (!event) throw new AppError("Event not found", 404);

    return prisma.eventRegistration.findMany({
      where: { eventId },
      orderBy: { registeredAt: "desc" },
      include: {
        user: { select: { id: true, fullName: true, email: true, role: true } },
      },
    });
  },

  // Employer Organizer Courses
  async listMyCourses(userId: string) {
    await getVerifiedOrganizer(userId);
    const rows = await prisma.course.findMany({
      where: { organizerUserId: userId },
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { enrollments: true } } },
    });
    return rows.map((c) => ({
      ...c,
      price: Number(c.price),
      enrollmentsCount: c._count.enrollments,
    }));
  },

  async createCourseSubmission(
    userId: string,
    body: unknown,
    file?: Express.Multer.File
  ) {
    const org = await getVerifiedOrganizer(userId);
    const payload = createCourseSchema.parse(body);

    let bannerImage = payload.bannerImage || null;
    if (file?.buffer?.length) {
      bannerImage = await optimizeAndUploadImage({
        buffer: file.buffer,
        publicId: `d5-connect/course-banners/${userId}/${randomUUID()}`,
        width: 1400,
        height: 800,
      });
    }

    const status = payload.submitNow ? "PENDING_APPROVAL" : "DRAFT";

    const created = await prisma.$transaction(async (tx) => {
      const course = await tx.course.create({
        data: {
          organizerUserId: org.userId,
          title: payload.title,
          category: payload.category,
          instructorName: payload.instructorName,
          description: payload.description,
          duration: payload.duration,
          mode: payload.mode as EventMode,
          price: payload.price,
          currency: payload.currency,
          bannerImage,
          status,
          certificateProvided: payload.certificateProvided ?? true,
          isFeatured: false,
          submittedAt: payload.submitNow ? new Date() : null,
        },
      });
      if (payload.submitNow) {
        await notifyAdminsEventOrCourse(
          tx,
          "Course",
          course.title,
          org.organizerName,
          course.id
        );
      }
      return course;
    });

    return { ...created, price: Number(created.price) };
  },

  async updateCourseSubmission(
    userId: string,
    courseId: string,
    body: unknown
  ) {
    const org = await getVerifiedOrganizer(userId);
    const payload = updateCourseSchema.parse(body);
    const existing = await prisma.course.findFirst({
      where: { id: courseId, organizerUserId: userId },
    });
    if (!existing) throw new AppError("Course submission not found", 404);
    if (existing.status !== "DRAFT" && existing.status !== "REJECTED") {
      throw new AppError("Only draft or rejected courses can be edited.", 400);
    }

    const nextStatus = payload.submitNow ? "PENDING_APPROVAL" : existing.status;

    return prisma.$transaction(async (tx) => {
      const updated = await tx.course.update({
        where: { id: existing.id },
        data: {
          ...(payload.title !== undefined ? { title: payload.title } : {}),
          ...(payload.category !== undefined ? { category: payload.category } : {}),
          ...(payload.instructorName !== undefined
            ? { instructorName: payload.instructorName }
            : {}),
          ...(payload.description !== undefined
            ? { description: payload.description }
            : {}),
          ...(payload.duration !== undefined ? { duration: payload.duration } : {}),
          ...(payload.mode !== undefined ? { mode: payload.mode as EventMode } : {}),
          ...(payload.price !== undefined ? { price: payload.price } : {}),
          ...(payload.certificateProvided !== undefined
            ? { certificateProvided: payload.certificateProvided }
            : {}),
          status: nextStatus,
          ...(payload.submitNow
            ? { submittedAt: new Date(), rejectionReason: null }
            : {}),
        },
      });

      if (payload.submitNow) {
        await notifyAdminsEventOrCourse(
          tx,
          "Course",
          updated.title,
          org.organizerName,
          updated.id
        );
      }
      return { ...updated, price: Number(updated.price) };
    });
  },

  async submitCourseForApproval(userId: string, courseId: string) {
    const org = await getVerifiedOrganizer(userId);
    const existing = await prisma.course.findFirst({
      where: { id: courseId, organizerUserId: userId },
    });
    if (!existing) throw new AppError("Course not found", 404);
    if (existing.status !== "DRAFT" && existing.status !== "REJECTED") {
      throw new AppError("Course is already submitted or published.", 400);
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.course.update({
        where: { id: existing.id },
        data: {
          status: "PENDING_APPROVAL",
          submittedAt: new Date(),
          rejectionReason: null,
        },
      });
      await notifyAdminsEventOrCourse(
        tx,
        "Course",
        updated.title,
        org.organizerName,
        updated.id
      );
      return { ...updated, price: Number(updated.price) };
    });
  },
};

