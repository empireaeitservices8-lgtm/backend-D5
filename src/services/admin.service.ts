import { z } from "zod";
import { randomUUID } from "node:crypto";
import { prisma } from "../config/database";
import {
  Prisma,
  type EventMode,
  type EventType,
  type JobStatus,
  type PublishStatus,
  type UserRole,
  type UserStatus,
} from "../generated/prisma/client";
import { AppError } from "../utils/AppError";
import { createNotification } from "./notification.service";
import { recordAuditLog } from "./audit.service";
import { entitlementService } from "./entitlement.service";

const userStatusSchema = z.object({
  status: z.enum(["ACTIVE", "INACTIVE", "SUSPENDED"]),
  reason: z.string().trim().max(500).optional(),
});

const moderateJobSchema = z.object({
  status: z
    .enum(["DRAFT", "PAUSED", "CLOSED", "ARCHIVED"])
    .optional(),
  isFeatured: z.boolean().optional(),
  reason: z.string().trim().min(3, "Moderation reason is required").max(1000),
});

const approveJobSchema = z.object({
  reason: z.string().trim().max(1000).optional(),
  isFeatured: z.boolean().optional(),
});

const rejectJobSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(5, "A meaningful rejection reason (at least 5 characters) is required")
    .max(1000),
});

const categorySchema = z.object({
  kind: z.enum([
    "SPECIALTY",
    "DEPARTMENT",
    "JOB_CATEGORY",
    "ORGANIZATION_TYPE",
    "COURSE_CATEGORY",
    "EVENT_CATEGORY",
  ]),
  name: z.string().trim().min(2).max(150),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(150)
    .regex(/^[a-z0-9-]+$/, "Slug must contain lowercase letters, numbers, and hyphens")
    .optional(),
  isActive: z.boolean().default(true),
  sortOrder: z.coerce.number().int().default(0),
});

const eventPayloadSchema = z.object({
  title: z.string().trim().min(3).max(255),
  description: z.string().trim().min(10).max(5000),
  organizer: z.string().trim().min(2).max(200),
  category: z.enum([
    "CONFERENCE",
    "WORKSHOP",
    "WEBINAR",
    "COURSE",
    "JOB_FAIR",
    "HEALTH_FAIR",
    "SHORT_COURSE",
  ]),
  mode: z.enum(["ONLINE", "OFFLINE", "HYBRID"]),
  status: z
    .enum([
      "DRAFT",
      "PUBLISHED",
      "CANCELLED",
      "PENDING_APPROVAL",
      "REJECTED",
      "ARCHIVED",
    ])
    .default("DRAFT"),
  startDate: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Invalid start date"),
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
  location: z.string().trim().min(2).max(255),
  meetingLink: z.string().trim().max(500).optional().nullable(),
  duration: z.string().trim().min(1).max(100),
  price: z.coerce.number().min(0).default(0),
  currency: z.string().trim().length(3).default("INR"),
  capacity: z.coerce.number().int().min(1).optional().nullable(),
  certificateProvided: z.boolean().default(false),
  bannerImage: z.string().trim().optional().nullable(),
  isFeatured: z.boolean().default(false),
});

const coursePayloadSchema = z.object({
  title: z.string().trim().min(3).max(255),
  category: z.string().trim().min(2).max(150),
  instructorName: z.string().trim().min(2).max(150),
  description: z.string().trim().min(10).max(5000),
  duration: z.string().trim().min(1).max(100),
  mode: z.enum(["ONLINE", "OFFLINE", "HYBRID"]).default("ONLINE"),
  price: z.coerce.number().min(0).default(0),
  currency: z.string().trim().length(3).default("INR"),
  bannerImage: z.string().trim().optional().nullable(),
  status: z
    .enum([
      "DRAFT",
      "PUBLISHED",
      "CANCELLED",
      "PENDING_APPROVAL",
      "REJECTED",
      "ARCHIVED",
    ])
    .default("DRAFT"),
  certificateProvided: z.boolean().default(true),
  isFeatured: z.boolean().default(false),
});

const newsPayloadSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(3)
    .max(255)
    .regex(/^[a-z0-9-]+$/, "Slug must contain lowercase letters, numbers, and hyphens")
    .optional(),
  title: z.string().trim().min(3).max(255),
  excerpt: z.string().trim().min(10).max(1000),
  content: z.string().trim().min(20),
  category: z.string().trim().min(2).max(100),
  author: z.string().trim().min(2).max(150).default("D5 Connect Editorial"),
  authorDesignation: z.string().trim().max(150).optional().nullable(),
  coverImage: z.string().trim().optional().nullable(),
  readingTime: z.coerce.number().int().min(1).max(60).default(4),
  status: z
    .enum([
      "DRAFT",
      "PUBLISHED",
      "CANCELLED",
      "PENDING_APPROVAL",
      "REJECTED",
      "ARCHIVED",
    ])
    .default("DRAFT"),
  isFeatured: z.boolean().default(false),
  isPinned: z.boolean().default(false),
  scheduledAt: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v && v.trim() ? v.trim() : null)),
  seoTitle: z.string().trim().max(255).optional().nullable(),
  seoDescription: z.string().trim().max(500).optional().nullable(),
});

const planPayloadSchema = z.object({
  code: z.string().trim().min(2).max(80).optional(),
  name: z.string().trim().min(2).max(150),
  audience: z.enum(["JOB_SEEKER", "EMPLOYER"]),
  description: z.string().trim().min(5).max(1000),
  price: z.coerce.number().min(0).optional(),
  durationMonths: z.coerce.number().int().min(1).max(36).default(1),
  monthlyPrice: z.coerce.number().min(0).optional(),
  yearlyPrice: z.coerce.number().min(0).optional(),
  currency: z.string().trim().length(3).default("INR"),
  applicationLimit: z.coerce.number().int().min(0).default(0),
  isUnlimitedApplications: z.boolean().default(false),
  jobPostLimit: z.coerce.number().int().min(0).optional().nullable(),
  isUnlimitedJobPosts: z.boolean().default(false),
  talentSearchAccess: z.boolean().default(false),
  talentSearchLimit: z.coerce.number().int().min(0).optional().nullable(),
  viewApplicantsAccess: z.boolean().default(true),
  chatAccess: z.boolean().default(false),
  newsPostAccess: z.boolean().default(false),
  portfolioAccess: z.boolean().default(false),
  featuredProfileAccess: z.boolean().default(false),
  featuredJobAccess: z.boolean().default(false),
  features: z.array(z.string().trim().min(1)).default([]),
  isActive: z.boolean().default(true),
  isPopular: z.boolean().default(false),
});

const subscriptionStatusSchema = z.object({
  status: z.enum(["CANCELLED", "REVOKED"]),
  reason: z.string().trim().max(500).optional(),
});

const contentSectionSchema = z.object({
  key: z.string().trim().min(2).max(100),
  title: z.string().trim().min(1).max(255),
  subtitle: z.string().trim().optional().nullable(),
  body: z.string().trim().optional().nullable(),
  data: z.unknown().optional(),
  isActive: z.boolean().default(true),
});

const platformSettingSchema = z.object({
  key: z.string().trim().min(2).max(100),
  value: z.string(),
  description: z.string().trim().max(255).optional().nullable(),
});

function toSlug(text: string) {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export const adminService = {
  async getOverview() {
    const now = new Date();
    const sevenDaysLater = new Date(now.getTime() + 7 * 86400_000);
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const sixMonthsStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1)
    );

    const realPaymentWhere: Prisma.PaymentWhereInput = {
      status: "CONFIRMED",
      isTestPayment: false,
      provider: { not: "TEST_GATEWAY" },
    };

    const [
      totalJobSeekers,
      totalEmployers,
      activeUsers,
      suspendedUsers,
      verifiedProfessionals,
      verifiedEmployers,
      publishedJobs,
      pendingJobApprovals,
      totalApplications,
      pendingCredentials,
      pendingEmployerVerifications,
      activeSubscriptions,
      expiringSubscriptions,
      upcomingEvents,
      confirmedRevenueAgg,
      monthlyRevenueAgg,
      sixMonthPayments,
      recentAuditLogs,
    ] = await Promise.all([
      prisma.user.count({ where: { role: "JOB_SEEKER" } }),
      prisma.user.count({ where: { role: "EMPLOYER" } }),
      prisma.user.count({ where: { status: "ACTIVE" } }),
      prisma.user.count({ where: { status: "SUSPENDED" } }),
      prisma.jobSeekerProfile.count({ where: { verificationStatus: "VERIFIED" } }),
      prisma.employerProfile.count({ where: { verificationStatus: "VERIFIED" } }),
      prisma.job.count({ where: { status: "PUBLISHED" } }),
      prisma.job.count({ where: { status: "PENDING_APPROVAL" } }),
      prisma.jobApplication.count(),
      prisma.credentialDocument.count({
        where: { status: { in: ["PENDING", "UNDER_REVIEW"] } },
      }),
      prisma.employerVerificationDocument.count({
        where: { status: { in: ["PENDING", "UNDER_REVIEW"] } },
      }),
      prisma.subscription.count({
        where: {
          status: "ACTIVE",
          revokedAt: null,
          startsAt: { lte: now },
          endsAt: { gt: now },
          isTestSubscription: false,
        },
      }),
      prisma.subscription.count({
        where: {
          status: "ACTIVE",
          revokedAt: null,
          isTestSubscription: false,
          endsAt: { gt: now, lte: sevenDaysLater },
        },
      }),
      prisma.event.count({
        where: { status: "PUBLISHED", startDate: { gte: now } },
      }),
      prisma.payment.aggregate({
        where: realPaymentWhere,
        _sum: { amount: true },
      }),
      prisma.payment.aggregate({
        where: {
          ...realPaymentWhere,
          OR: [
            { paidAt: { gte: monthStart } },
            { AND: [{ paidAt: null }, { createdAt: { gte: monthStart } }] },
          ],
        },
        _sum: { amount: true },
      }),
      prisma.payment.findMany({
        where: {
          ...realPaymentWhere,
          OR: [
            { paidAt: { gte: sixMonthsStart } },
            { AND: [{ paidAt: null }, { createdAt: { gte: sixMonthsStart } }] },
          ],
        },
        select: { amount: true, paidAt: true, createdAt: true },
      }),
      prisma.auditLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 10,
        include: {
          actor: { select: { fullName: true, email: true, role: true } },
        },
      }),
    ]);

    const monthBuckets = new Map<string, { revenue: number; count: number }>();
    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
      monthBuckets.set(key, { revenue: 0, count: 0 });
    }
    for (const p of sixMonthPayments) {
      const dt = p.paidAt ?? p.createdAt;
      const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
      const existing = monthBuckets.get(key);
      if (existing) {
        existing.revenue += Number(p.amount ?? 0);
        existing.count += 1;
      }
    }
    const monthlyRevenueChart = Array.from(monthBuckets.entries()).map(([month, v]) => {
      const [y, m] = month.split("-").map(Number);
      const label = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", {
        month: "short",
        year: "2-digit",
        timeZone: "UTC",
      });
      return {
        month,
        label,
        revenue: Number(v.revenue.toFixed(2)),
        count: v.count,
      };
    });

    return {
      stats: {
        totalJobSeekers,
        totalEmployers,
        activeUsers,
        suspendedUsers,
        verifiedProfessionals,
        verifiedEmployers,
        publishedJobs,
        pendingJobApprovals,
        totalApplications,
        pendingVerifications:
          pendingCredentials + pendingEmployerVerifications,
        pendingCredentials,
        pendingEmployerVerifications,
        activeSubscriptions,
        expiringSubscriptions,
        upcomingEvents,
        confirmedRevenue: Number(confirmedRevenueAgg._sum.amount ?? 0),
        monthlyConfirmedRevenue: Number(monthlyRevenueAgg._sum.amount ?? 0),
      },
      monthlyRevenueChart,
      recentActivity: recentAuditLogs.map((log) => ({
        id: log.id,
        action: log.action,
        entityType: log.entityType,
        entityId: log.entityId,
        actorName: log.actor.fullName,
        actorRole: log.actor.role,
        metadata: log.metadata,
        createdAt: log.createdAt.toISOString(),
      })),
    };
  },

  async listUsers(query: {
    role?: string;
    status?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Number(query.page) || 1;
    const limit = Math.min(Number(query.limit) || 20, 50);

    const where: Prisma.UserWhereInput = {
      ...(query.role ? { role: query.role as UserRole } : {}),
      ...(query.status ? { status: query.status as UserStatus } : {}),
      ...(query.search
        ? {
          OR: [
            { fullName: { contains: query.search } },
            { email: { contains: query.search } },
            {
              employerProfile: {
                organizationName: { contains: query.search },
              },
            },
          ],
        }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          role: true,
          status: true,
          isVerified: true,
          emailVerified: true,
          lastLoginAt: true,
          createdAt: true,
          jobSeekerProfile: {
            select: {
              id: true,
              designation: true,
              specialty: true,
              verificationStatus: true,
              city: true,
              state: true,
            },
          },
          employerProfile: {
            select: {
              id: true,
              organizationName: true,
              organizationType: true,
              verificationStatus: true,
              city: true,
              state: true,
            },
          },
        },
      }),
      prisma.user.count({ where }),
    ]);

    return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
  },

  async getUserById(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        status: true,
        isVerified: true,
        emailVerified: true,
        lastLoginAt: true,
        createdAt: true,
        jobSeekerProfile: true,
        employerProfile: true,
        adminProfile: true,
      },
    });
    if (!user) throw new AppError("User not found", 404);
    return user;
  },

  async updateUserStatus(adminUserId: string, targetUserId: string, body: unknown) {
    const payload = userStatusSchema.parse(body);

    if (adminUserId === targetUserId) {
      throw new AppError("You cannot change your own account status", 400);
    }

    return prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: targetUserId },
        select: { id: true, role: true, status: true, fullName: true },
      });
      if (!target) throw new AppError("User not found", 404);
      if (target.role === "ADMIN") {
        throw new AppError("Cannot suspend or deactivate an admin account", 403);
      }

      const updated = await tx.user.update({
        where: { id: target.id },
        data: { status: payload.status },
        select: {
          id: true,
          fullName: true,
          email: true,
          role: true,
          status: true,
          isVerified: true,
        },
      });

      if (payload.status !== "ACTIVE") {
        await tx.session.updateMany({
          where: { userId: target.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: `USER_STATUS_${payload.status}`,
        entityType: "User",
        entityId: target.id,
        metadata: {
          previousStatus: target.status,
          newStatus: payload.status,
          reason: payload.reason ?? null,
        },
      });

      return updated;
    });
  },

  async listJobs(query: {
    status?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Number(query.page) || 1;
    const limit = Math.min(Number(query.limit) || 20, 50);

    const where: Prisma.JobWhereInput = {
      ...(query.status ? { status: query.status as JobStatus } : {}),
      ...(query.search
        ? {
          OR: [
            { title: { contains: query.search } },
            { specialty: { contains: query.search } },
            { employer: { organizationName: { contains: query.search } } },
          ],
        }
        : {}),
    };

    const [rows, total, pendingApprovalCount] = await Promise.all([
      prisma.job.findMany({
        where,
        orderBy:
          query.status === "PENDING_APPROVAL"
            ? [{ submittedAt: "asc" }, { createdAt: "asc" }]
            : [{ createdAt: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
        include: {
          employer: {
            select: {
              id: true,
              organizationName: true,
              verificationStatus: true,
              city: true,
              state: true,
            },
          },
          _count: { select: { applications: true } },
        },
      }),
      prisma.job.count({ where }),
      prisma.job.count({ where: { status: "PENDING_APPROVAL" } }),
    ]);

    return {
      items: rows.map((j) => ({
        ...j,
        salaryMin: j.salaryMin !== null ? Number(j.salaryMin) : null,
        salaryMax: j.salaryMax !== null ? Number(j.salaryMax) : null,
        applicationsCount: j._count.applications,
      })),
      total,
      pendingApprovalCount,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async approveJob(adminUserId: string, jobId: string, body: unknown = {}) {
    const payload = approveJobSchema.parse(body || {});

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM jobs WHERE id = ${jobId} FOR UPDATE`;

      const job = await tx.job.findUnique({
        where: { id: jobId },
        include: {
          employer: {
            select: {
              id: true,
              userId: true,
              organizationName: true,
              verificationStatus: true,
              user: { select: { status: true } },
            },
          },
        },
      });
      if (!job) throw new AppError("Job not found", 404);

      if (job.status !== "PENDING_APPROVAL") {
        throw new AppError(
          `Only jobs in PENDING_APPROVAL status can be approved (current: ${job.status}).`,
          409
        );
      }

      if (job.employer.user.status !== "ACTIVE") {
        throw new AppError(
          "Cannot approve job because the employer account is not active.",
          403
        );
      }

      if (job.employer.verificationStatus !== "VERIFIED") {
        throw new AppError(
          "Employer organization must be VERIFIED before approving this job.",
          403
        );
      }

      if (
        job.applicationDeadline &&
        job.applicationDeadline.getTime() <= Date.now()
      ) {
        throw new AppError(
          "Cannot approve job because its application deadline has passed.",
          400
        );
      }

      const finalizedRes = await tx.jobQuotaReservation.findFirst({
        where: { jobId: job.id, status: "FINALIZED" },
        select: { id: true },
      });
      const isMaterialEditReapproval =
        job.approvalType === "MATERIAL_EDIT" &&
        (Boolean(finalizedRes) || job.publishedAt !== null);

      if (!isMaterialEditReapproval) {
        await entitlementService.finalizeJobReservation(tx, job.id, {
          allowExpiredReservationApproval: true,
        });
      }

      const now = new Date();
      const updated = await tx.job.update({
        where: { id: job.id },
        data: {
          status: "PUBLISHED",
          publishedAt: job.publishedAt ?? now,
          reviewedAt: now,
          reviewedByAdminId: adminUserId,
          rejectionReason: null,
          closedAt: null,
          ...(payload.isFeatured !== undefined
            ? { isFeatured: payload.isFeatured }
            : {}),
          updatedAt: now,
        },
      });

      const moderationReason =
        payload.reason ||
        (isMaterialEditReapproval
          ? "Material edit changes approved by administration"
          : "Approved for publication by administration");

      await tx.jobModerationLog.create({
        data: {
          jobId: job.id,
          adminUserId,
          action: isMaterialEditReapproval
            ? "MATERIAL_EDIT_APPROVED"
            : "APPROVED",
          reason: moderationReason,
          previousStatus: "PENDING_APPROVAL",
          newStatus: "PUBLISHED",
        },
      });

      await createNotification(tx, {
        userId: job.employer.userId,
        type: "JOB_MODERATION",
        title: "Job Approved & Published",
        message: `Your job "${job.title}" has been approved and is now live.`,
        link: "/employer/jobs",
        entityType: "Job",
        entityId: job.id,
      });

      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: isMaterialEditReapproval
          ? "JOB_MATERIAL_EDIT_APPROVED"
          : "JOB_APPROVED",
        entityType: "Job",
        entityId: job.id,
        metadata: {
          approvalType: job.approvalType,
          reason: moderationReason,
          previousStatus: "PENDING_APPROVAL",
          newStatus: "PUBLISHED",
        },
      });

      return updated;
    });
  },

  async rejectJob(adminUserId: string, jobId: string, body: unknown) {
    const payload = rejectJobSchema.parse(body);

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM jobs WHERE id = ${jobId} FOR UPDATE`;

      const job = await tx.job.findUnique({
        where: { id: jobId },
        include: {
          employer: { select: { userId: true } },
        },
      });
      if (!job) throw new AppError("Job not found", 404);

      if (job.status !== "PENDING_APPROVAL") {
        throw new AppError(
          `Only jobs in PENDING_APPROVAL status can be rejected (current: ${job.status}).`,
          409
        );
      }

      const finalizedRes = await tx.jobQuotaReservation.findFirst({
        where: { jobId: job.id, status: "FINALIZED" },
        select: { id: true },
      });
      const isMaterialEditReapproval =
        job.approvalType === "MATERIAL_EDIT" &&
        (Boolean(finalizedRes) || job.publishedAt !== null);

      if (!isMaterialEditReapproval) {
        await entitlementService.releaseJobReservation(tx, job.id);
      }

      const now = new Date();
      const updated = await tx.job.update({
        where: { id: job.id },
        data: {
          status: "REJECTED",
          reviewedAt: now,
          reviewedByAdminId: adminUserId,
          rejectionReason: payload.reason,
          updatedAt: now,
        },
      });

      await tx.jobModerationLog.create({
        data: {
          jobId: job.id,
          adminUserId,
          action: isMaterialEditReapproval
            ? "MATERIAL_EDIT_REJECTED"
            : "REJECTED",
          reason: payload.reason,
          previousStatus: "PENDING_APPROVAL",
          newStatus: "REJECTED",
        },
      });

      await createNotification(tx, {
        userId: job.employer.userId,
        type: "JOB_MODERATION",
        title: "Job Submission Rejected",
        message: `Your job "${job.title}" was rejected: ${payload.reason}`,
        link: "/employer/jobs",
        entityType: "Job",
        entityId: job.id,
      });

      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: isMaterialEditReapproval
          ? "JOB_MATERIAL_EDIT_REJECTED"
          : "JOB_REJECTED",
        entityType: "Job",
        entityId: job.id,
        metadata: {
          approvalType: job.approvalType,
          reason: payload.reason,
          previousStatus: "PENDING_APPROVAL",
          newStatus: "REJECTED",
        },
      });

      return updated;
    });
  },

  async getJobModerationLogs(jobId: string) {
    const job = await prisma.job.findUnique({
      where: { id: jobId },
      select: { id: true },
    });
    if (!job) throw new AppError("Job not found", 404);

    return prisma.jobModerationLog.findMany({
      where: { jobId },
      orderBy: { createdAt: "desc" },
      include: {
        admin: { select: { fullName: true, email: true } },
      },
    });
  },

  async moderateJob(adminUserId: string, jobId: string, body: unknown) {
    const payload = moderateJobSchema.parse(body);

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM jobs WHERE id = ${jobId} FOR UPDATE`;
      const job = await tx.job.findUnique({
        where: { id: jobId },
        include: { employer: { select: { userId: true } } },
      });
      if (!job) throw new AppError("Job not found", 404);

      const nextStatus = payload.status ?? job.status;
      if (payload.status === "PAUSED" && job.status !== "PUBLISHED") {
        throw new AppError("Only published jobs can be paused.", 400);
      }
      if (payload.isFeatured === true && nextStatus !== "PUBLISHED") {
        throw new AppError("Only published jobs can be featured.", 400);
      }
      if (
        job.status === "PENDING_APPROVAL" &&
        (nextStatus === "CLOSED" || nextStatus === "ARCHIVED" || nextStatus === "DRAFT")
      ) {
        await entitlementService.releasePendingReservationIfExists(tx, job.id);
      }

      const updated = await tx.job.update({
        where: { id: job.id },
        data: {
          status: nextStatus,
          ...(payload.isFeatured !== undefined
            ? { isFeatured: payload.isFeatured }
            : {}),
          ...(nextStatus === "CLOSED" ? { closedAt: new Date() } : {}),
          ...(nextStatus === "ARCHIVED" ? { archivedAt: new Date() } : {}),
        },
      });

      await tx.jobModerationLog.create({
        data: {
          jobId: job.id,
          adminUserId,
          action: payload.status
            ? `STATUS_${payload.status}`
            : `FEATURED_${String(payload.isFeatured)}`,
          reason: payload.reason,
          previousStatus: job.status,
          newStatus: nextStatus,
        },
      });

      await createNotification(tx, {
        userId: job.employer.userId,
        type: "JOB_MODERATION",
        title: "Job Listing Moderated",
        message: `Your job "${job.title}" was updated by administration: ${payload.reason}`,
        link: "/employer/jobs",
        entityType: "Job",
        entityId: job.id,
      });

      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: "JOB_MODERATED",
        entityType: "Job",
        entityId: job.id,
        metadata: {
          previousStatus: job.status,
          newStatus: nextStatus,
          isFeatured: updated.isFeatured,
          reason: payload.reason,
        },
      });

      return updated;
    });
  },

  async listApplicationsOverview(query: { status?: string; page?: number; limit?: number }) {
    const page = Number(query.page) || 1;
    const limit = Math.min(Number(query.limit) || 20, 50);

    const where: Prisma.JobApplicationWhereInput = {
      ...(query.status
        ? {
          status: query.status as
            | "SUBMITTED"
            | "UNDER_REVIEW"
            | "SHORTLISTED"
            | "INTERVIEW_SCHEDULED"
            | "SELECTED"
            | "REJECTED"
            | "WITHDRAWN",
        }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.jobApplication.findMany({
        where,
        orderBy: { appliedAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          status: true,
          appliedAt: true,
          job: {
            select: {
              id: true,
              title: true,
              employer: { select: { organizationName: true } },
            },
          },
          jobSeeker: {
            select: {
              designation: true,
              user: { select: { fullName: true, email: true } },
            },
          },
        },
      }),
      prisma.jobApplication.count({ where }),
    ]);

    return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
  },

  // Master Categories
  async listCategories(kind?: string) {
    return prisma.masterCategory.findMany({
      where: kind ? { kind } : undefined,
      orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
    });
  },

  async createCategory(adminUserId: string, body: unknown) {
    const payload = categorySchema.parse(body);
    const slug = payload.slug || toSlug(payload.name);

    const created = await prisma.masterCategory.create({
      data: {
        kind: payload.kind,
        name: payload.name,
        slug,
        isActive: payload.isActive,
        sortOrder: payload.sortOrder,
      },
    });

    await recordAuditLog(prisma, {
      actorUserId: adminUserId,
      action: "CATEGORY_CREATED",
      entityType: "MasterCategory",
      entityId: created.id,
      metadata: { kind: created.kind, name: created.name },
    });

    return created;
  },

  async updateCategory(adminUserId: string, id: string, body: unknown) {
    const payload = categorySchema.partial().parse(body);
    const updated = await prisma.masterCategory.update({
      where: { id },
      data: {
        ...(payload.name !== undefined ? { name: payload.name } : {}),
        ...(payload.isActive !== undefined ? { isActive: payload.isActive } : {}),
        ...(payload.sortOrder !== undefined ? { sortOrder: payload.sortOrder } : {}),
      },
    });

    await recordAuditLog(prisma, {
      actorUserId: adminUserId,
      action: "CATEGORY_UPDATED",
      entityType: "MasterCategory",
      entityId: updated.id,
    });
    return updated;
  },

  async deleteCategory(adminUserId: string, id: string) {
    await prisma.masterCategory.delete({ where: { id } });
    await recordAuditLog(prisma, {
      actorUserId: adminUserId,
      action: "CATEGORY_DELETED",
      entityType: "MasterCategory",
      entityId: id,
    });
  },

  // Events CRUD
  async listEvents() {
    const rows = await prisma.event.findMany({
      orderBy: [{ status: "asc" }, { startDate: "desc" }],
      include: {
        organizerUser: {
          select: { id: true, fullName: true, email: true },
        },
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
      registrationDeadline: e.registrationDeadline?.toISOString() ?? null,
    }));
  },

  async createEvent(adminUserId: string, body: unknown) {
    const payload = eventPayloadSchema.parse(body);
    const startAt = new Date(payload.startDate);
    if (startAt.getTime() <= Date.now()) {
      throw new AppError(
        "Event start date and time must be in the future.",
        400
      );
    }
    const endAt = payload.endDate ? new Date(payload.endDate) : null;
    if (endAt && endAt.getTime() <= startAt.getTime()) {
      throw new AppError(
        "Event end date and time must be later than start date and time.",
        400
      );
    }
    const deadlineAt = payload.registrationDeadline
      ? new Date(payload.registrationDeadline)
      : null;
    if (deadlineAt && (Number.isNaN(deadlineAt.getTime()) || deadlineAt.getTime() > startAt.getTime())) {
      throw new AppError(
        "Registration deadline must be on or before event start time.",
        400
      );
    }
    const created = await prisma.event.create({
      data: {
        title: payload.title,
        description: payload.description,
        organizer: payload.organizer,
        category: payload.category as EventType,
        mode: payload.mode as EventMode,
        status: payload.status as PublishStatus,
        startDate: startAt,
        endDate: endAt,
        registrationDeadline: deadlineAt,
        location: payload.location,
        meetingLink: payload.meetingLink || null,
        duration: payload.duration,
        price: payload.price,
        currency: payload.currency,
        capacity: payload.capacity ?? null,
        certificateProvided: payload.certificateProvided,
        bannerImage: payload.bannerImage || null,
        isFeatured: payload.isFeatured,
      },
    });
    await recordAuditLog(prisma, {
      actorUserId: adminUserId,
      action: "EVENT_CREATED",
      entityType: "Event",
      entityId: created.id,
      metadata: { title: created.title },
    });
    return { ...created, price: Number(created.price) };
  },

  async updateEvent(adminUserId: string, eventId: string, body: unknown) {
    const payload = eventPayloadSchema.partial().parse(body);
    const existing = await prisma.event.findUnique({ where: { id: eventId } });
    if (!existing) throw new AppError("Event not found", 404);

    const effectiveStart = payload.startDate
      ? new Date(payload.startDate)
      : existing.startDate;
    if (
      payload.startDate &&
      existing.startDate.getTime() > Date.now() &&
      effectiveStart.getTime() <= Date.now()
    ) {
      throw new AppError(
        "Event start date and time must be in the future.",
        400
      );
    }
    const effectiveEnd =
      payload.endDate !== undefined
        ? payload.endDate
          ? new Date(payload.endDate)
          : null
        : existing.endDate;
    if (effectiveEnd && effectiveEnd.getTime() <= effectiveStart.getTime()) {
      throw new AppError(
        "Event end date and time must be later than start date and time.",
        400
      );
    }
    const scheduleOrVenueChanged =
      existing.status === "PUBLISHED" &&
      ((payload.startDate !== undefined &&
        new Date(payload.startDate).getTime() !== existing.startDate.getTime()) ||
        (payload.location !== undefined && payload.location !== existing.location) ||
        (payload.meetingLink !== undefined &&
          (payload.meetingLink || null) !== existing.meetingLink));

    const updated = await prisma.$transaction(async (tx) => {
      const ev = await tx.event.update({
        where: { id: eventId },
        data: {
          ...(payload.title !== undefined ? { title: payload.title } : {}),
          ...(payload.description !== undefined
            ? { description: payload.description }
            : {}),
          ...(payload.organizer !== undefined
            ? { organizer: payload.organizer }
            : {}),
          ...(payload.category !== undefined
            ? { category: payload.category as EventType }
            : {}),
          ...(payload.mode !== undefined
            ? { mode: payload.mode as EventMode }
            : {}),
          ...(payload.status !== undefined
            ? { status: payload.status as PublishStatus }
            : {}),
          ...(payload.startDate !== undefined
            ? { startDate: new Date(payload.startDate) }
            : {}),
          ...(payload.endDate !== undefined
            ? { endDate: payload.endDate ? new Date(payload.endDate) : null }
            : {}),
          ...(payload.registrationDeadline !== undefined
            ? {
                registrationDeadline: payload.registrationDeadline
                  ? new Date(payload.registrationDeadline)
                  : null,
              }
            : {}),
          ...(payload.location !== undefined
            ? { location: payload.location }
            : {}),
          ...(payload.meetingLink !== undefined
            ? { meetingLink: payload.meetingLink || null }
            : {}),
          ...(payload.duration !== undefined
            ? { duration: payload.duration }
            : {}),
          ...(payload.price !== undefined ? { price: payload.price } : {}),
          ...(payload.capacity !== undefined
            ? { capacity: payload.capacity ?? null }
            : {}),
          ...(payload.certificateProvided !== undefined
            ? { certificateProvided: payload.certificateProvided }
            : {}),
          ...(payload.bannerImage !== undefined
            ? { bannerImage: payload.bannerImage || null }
            : {}),
          ...(payload.isFeatured !== undefined
            ? { isFeatured: payload.isFeatured }
            : {}),
        },
      });

      if (scheduleOrVenueChanged) {
        const activeRegs = await tx.eventRegistration.findMany({
          where: { eventId, status: "REGISTERED" },
          select: { userId: true },
        });
        for (const r of activeRegs) {
          await createNotification(tx, {
            userId: r.userId,
            type: "EVENT_REGISTRATION",
            title: "Important Event Update",
            message: `Schedule or venue details were updated for "${ev.title}".`,
            link: "/job-seeker/events",
            entityType: "Event",
            entityId: ev.id,
          });
        }
      }

      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: "EVENT_UPDATED",
        entityType: "Event",
        entityId: ev.id,
      });

      return ev;
    });

    return { ...updated, price: Number(updated.price) };
  },

  async approveEvent(
    adminUserId: string,
    eventId: string,
    body?: { isFeatured?: boolean }
  ) {
    const existing = await prisma.event.findUnique({ where: { id: eventId } });
    if (!existing) throw new AppError("Event not found", 404);
    if (existing.startDate.getTime() <= Date.now()) {
      throw new AppError("Cannot approve an event with a past start date.", 400);
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.event.update({
        where: { id: eventId },
        data: {
          status: "PUBLISHED",
          reviewedAt: new Date(),
          reviewedByAdminId: adminUserId,
          rejectionReason: null,
          ...(body?.isFeatured !== undefined ? { isFeatured: body.isFeatured } : {}),
        },
      });

      if (existing.organizerUserId) {
        await createNotification(tx, {
          userId: existing.organizerUserId,
          type: "EVENT_REGISTRATION",
          title: "Event Approved & Published",
          message: `Your event "${updated.title}" has been approved and published.`,
          link: "/employer/events",
          entityType: "Event",
          entityId: updated.id,
        });
      }

      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: "EVENT_APPROVED",
        entityType: "Event",
        entityId: updated.id,
      });

      return { ...updated, price: Number(updated.price) };
    });
  },

  async rejectEvent(adminUserId: string, eventId: string, reason: string) {
    const cleanReason = reason?.trim();
    if (!cleanReason || cleanReason.length < 5) {
      throw new AppError("Rejection reason (at least 5 characters) is required.", 400);
    }
    const existing = await prisma.event.findUnique({ where: { id: eventId } });
    if (!existing) throw new AppError("Event not found", 404);

    return prisma.$transaction(async (tx) => {
      const updated = await tx.event.update({
        where: { id: eventId },
        data: {
          status: "REJECTED",
          reviewedAt: new Date(),
          reviewedByAdminId: adminUserId,
          rejectionReason: cleanReason,
        },
      });

      if (existing.organizerUserId) {
        await createNotification(tx, {
          userId: existing.organizerUserId,
          type: "EVENT_REGISTRATION",
          title: "Event Submission Rejected",
          message: `"${updated.title}" requires revisions: ${cleanReason}`,
          link: "/employer/events",
          entityType: "Event",
          entityId: updated.id,
        });
      }

      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: "EVENT_REJECTED",
        entityType: "Event",
        entityId: updated.id,
        metadata: { reason: cleanReason },
      });

      return { ...updated, price: Number(updated.price) };
    });
  },

  async cancelEventByAdmin(
    adminUserId: string,
    eventId: string,
    reason?: string
  ) {
    const existing = await prisma.event.findUnique({
      where: { id: eventId },
      include: {
        registrations: {
          where: { status: "REGISTERED" },
          select: { userId: true },
        },
      },
    });
    if (!existing) throw new AppError("Event not found", 404);
    const cancelReason = reason?.trim() || "Cancelled by platform administration";

    return prisma.$transaction(async (tx) => {
      const updated = await tx.event.update({
        where: { id: eventId },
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

      if (existing.organizerUserId) {
        await createNotification(tx, {
          userId: existing.organizerUserId,
          type: "EVENT_REGISTRATION",
          title: "Event Cancelled",
          message: `"${existing.title}" was cancelled by Admin. Reason: ${cancelReason}`,
          link: "/employer/events",
          entityType: "Event",
          entityId: existing.id,
        });
      }

      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: "EVENT_CANCELLED",
        entityType: "Event",
        entityId: updated.id,
        metadata: { reason: cancelReason },
      });

      return { ...updated, price: Number(updated.price) };
    });
  },

  async archiveEvent(adminUserId: string, eventId: string) {
    const existing = await prisma.event.findUnique({ where: { id: eventId } });
    if (!existing) throw new AppError("Event not found", 404);

    const updated = await prisma.event.update({
      where: { id: eventId },
      data: {
        status: "ARCHIVED",
        archivedAt: new Date(),
      },
    });
    await recordAuditLog(prisma, {
      actorUserId: adminUserId,
      action: "EVENT_ARCHIVED",
      entityType: "Event",
      entityId: updated.id,
    });
    return { ...updated, price: Number(updated.price) };
  },

  async markEventRegistrationAttended(
    adminUserId: string,
    eventId: string,
    registrationId: string
  ) {
    const reg = await prisma.eventRegistration.findFirst({
      where: { id: registrationId, eventId },
      include: { event: true },
    });
    if (!reg) throw new AppError("Event registration not found", 404);
    if (reg.status === "CANCELLED") {
      throw new AppError("Cancelled registration cannot be marked attended.", 400);
    }

    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.eventRegistration.update({
        where: { id: reg.id },
        data: {
          status: "ATTENDED",
          ...(reg.event.certificateProvided && !reg.certificateCode
            ? {
                certificateCode: `EVT-${randomUUID().slice(0, 8).toUpperCase()}`,
                certificateIssuedAt: now,
              }
            : {}),
        },
      });

      await createNotification(tx, {
        userId: reg.userId,
        type: "EVENT_REGISTRATION",
        title: reg.event.certificateProvided
          ? "Attendance Confirmed & Certificate Issued"
          : "Event Attendance Confirmed",
        message: reg.event.certificateProvided
          ? `Your attendance for "${reg.event.title}" was confirmed and your certificate is ready.`
          : `Your attendance for "${reg.event.title}" has been verified.`,
        link: "/job-seeker/events",
        entityType: "EventRegistration",
        entityId: reg.id,
      });

      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: "EVENT_ATTENDANCE_VERIFIED",
        entityType: "EventRegistration",
        entityId: reg.id,
      });
      return next;
    });

    return updated;
  },

  async sendUpcomingEventReminders(adminUserId?: string) {
    const now = new Date();
    const next24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    const upcomingEvents = await prisma.event.findMany({
      where: {
        status: "PUBLISHED",
        startDate: { gt: now, lte: next24h },
      },
      include: {
        registrations: {
          where: { status: "REGISTERED" },
          select: { userId: true },
        },
      },
    });

    let remindersSent = 0;

    for (const ev of upcomingEvents) {
      for (const reg of ev.registrations) {
        const sent = await prisma.$transaction(async (tx) => {
          try {
            await tx.eventReminderLog.create({
              data: {
                eventId: ev.id,
                userId: reg.userId,
                reminderType: "UPCOMING_24H",
              },
            });
          } catch (err) {
            if (
              err instanceof Prisma.PrismaClientKnownRequestError &&
              err.code === "P2002"
            ) {
              return false;
            }
            throw err;
          }

          await createNotification(tx, {
            userId: reg.userId,
            type: "EVENT_REGISTRATION",
            title: "Upcoming Event Reminder",
            message: `Reminder: "${ev.title}" starts within 24 hours (${ev.startDate.toLocaleString("en-IN")}).`,
            link: "/job-seeker/events",
            entityType: "Event",
            entityId: ev.id,
          });
          return true;
        });

        if (sent) remindersSent++;
      }
    }

    if (adminUserId) {
      await recordAuditLog(prisma, {
        actorUserId: adminUserId,
        action: "EVENT_REMINDERS_DISPATCHED",
        entityType: "Event",
        metadata: { eventsScanned: upcomingEvents.length, remindersSent },
      });
    }

    return { eventsScanned: upcomingEvents.length, remindersSent };
  },

  async listEventRegistrations(eventId: string) {
    return prisma.eventRegistration.findMany({
      where: { eventId },
      orderBy: { registeredAt: "desc" },
      include: {
        user: { select: { id: true, fullName: true, email: true, role: true } },
      },
    });
  },

  // Courses CRUD
  async listCourses() {
    const rows = await prisma.course.findMany({
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { enrollments: true } } },
    });
    return rows.map((c) => ({
      ...c,
      price: Number(c.price),
      enrollmentsCount: c._count.enrollments,
    }));
  },

  async createCourse(adminUserId: string, body: unknown) {
    const payload = coursePayloadSchema.parse(body);
    const created = await prisma.course.create({
      data: {
        title: payload.title,
        category: payload.category,
        instructorName: payload.instructorName,
        description: payload.description,
        duration: payload.duration,
        mode: payload.mode as EventMode,
        price: payload.price,
        currency: payload.currency,
        bannerImage: payload.bannerImage || null,
        status: payload.status as PublishStatus,
        certificateProvided: payload.certificateProvided,
        isFeatured: payload.isFeatured,
      },
    });
    await recordAuditLog(prisma, {
      actorUserId: adminUserId,
      action: "COURSE_CREATED",
      entityType: "Course",
      entityId: created.id,
      metadata: { title: created.title },
    });
    return { ...created, price: Number(created.price) };
  },

  async updateCourse(adminUserId: string, courseId: string, body: unknown) {
    const payload = coursePayloadSchema.partial().parse(body);
    const updated = await prisma.course.update({
      where: { id: courseId },
      data: {
        ...(payload.title !== undefined ? { title: payload.title } : {}),
        ...(payload.category !== undefined
          ? { category: payload.category }
          : {}),
        ...(payload.instructorName !== undefined
          ? { instructorName: payload.instructorName }
          : {}),
        ...(payload.description !== undefined
          ? { description: payload.description }
          : {}),
        ...(payload.duration !== undefined
          ? { duration: payload.duration }
          : {}),
        ...(payload.mode !== undefined
          ? { mode: payload.mode as EventMode }
          : {}),
        ...(payload.price !== undefined ? { price: payload.price } : {}),
        ...(payload.bannerImage !== undefined
          ? { bannerImage: payload.bannerImage || null }
          : {}),
        ...(payload.status !== undefined
          ? { status: payload.status as PublishStatus }
          : {}),
        ...(payload.certificateProvided !== undefined
          ? { certificateProvided: payload.certificateProvided }
          : {}),
        ...(payload.isFeatured !== undefined
          ? { isFeatured: payload.isFeatured }
          : {}),
      },
    });
    await recordAuditLog(prisma, {
      actorUserId: adminUserId,
      action: "COURSE_UPDATED",
      entityType: "Course",
      entityId: updated.id,
    });
    return { ...updated, price: Number(updated.price) };
  },

  async markCourseEnrollmentCompleted(
    adminUserId: string,
    enrollmentId: string
  ) {
    const enrollment = await prisma.courseEnrollment.findUnique({
      where: { id: enrollmentId },
      include: { course: true },
    });
    if (!enrollment) throw new AppError("Enrollment not found", 404);

    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.courseEnrollment.update({
        where: { id: enrollment.id },
        data: {
          status: "COMPLETED",
          progressPercent: 100,
          completedAt: now,
          ...(enrollment.course.certificateProvided && !enrollment.certificateCode
            ? {
                certificateCode: `CERT-${randomUUID().slice(0, 8).toUpperCase()}`,
                certificateIssuedAt: now,
              }
            : {}),
        },
      });
      await createNotification(tx, {
        userId: enrollment.userId,
        type: "COURSE_ENROLLMENT",
        title: enrollment.course.certificateProvided
          ? "Course Completed & Certificate Ready"
          : "Course Completed",
        message: `You completed "${enrollment.course.title}".`,
        link: "/job-seeker/events",
        entityType: "CourseEnrollment",
        entityId: next.id,
      });
      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: "COURSE_ENROLLMENT_COMPLETED",
        entityType: "CourseEnrollment",
        entityId: next.id,
      });
      return next;
    });
    return updated;
  },

  async approveCourse(
    adminUserId: string,
    courseId: string,
    body?: { isFeatured?: boolean }
  ) {
    const existing = await prisma.course.findUnique({ where: { id: courseId } });
    if (!existing) throw new AppError("Course not found", 404);
    return prisma.$transaction(async (tx) => {
      const updated = await tx.course.update({
        where: { id: courseId },
        data: {
          status: "PUBLISHED",
          reviewedAt: new Date(),
          reviewedByAdminId: adminUserId,
          rejectionReason: null,
          ...(body?.isFeatured !== undefined ? { isFeatured: body.isFeatured } : {}),
        },
      });
      if (existing.organizerUserId) {
        await createNotification(tx, {
          userId: existing.organizerUserId,
          type: "COURSE_ENROLLMENT",
          title: "Course Approved & Published",
          message: `Your course "${updated.title}" has been approved and published.`,
          link: "/employer/events",
          entityType: "Course",
          entityId: updated.id,
        });
      }
      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: "COURSE_APPROVED",
        entityType: "Course",
        entityId: updated.id,
      });
      return { ...updated, price: Number(updated.price) };
    });
  },

  async rejectCourse(adminUserId: string, courseId: string, reason: string) {
    const cleanReason = reason?.trim();
    if (!cleanReason || cleanReason.length < 5) {
      throw new AppError("Rejection reason (at least 5 characters) is required.", 400);
    }
    const existing = await prisma.course.findUnique({ where: { id: courseId } });
    if (!existing) throw new AppError("Course not found", 404);
    return prisma.$transaction(async (tx) => {
      const updated = await tx.course.update({
        where: { id: courseId },
        data: {
          status: "REJECTED",
          reviewedAt: new Date(),
          reviewedByAdminId: adminUserId,
          rejectionReason: cleanReason,
        },
      });
      if (existing.organizerUserId) {
        await createNotification(tx, {
          userId: existing.organizerUserId,
          type: "COURSE_ENROLLMENT",
          title: "Course Submission Rejected",
          message: `"${updated.title}" requires revisions: ${cleanReason}`,
          link: "/employer/events",
          entityType: "Course",
          entityId: updated.id,
        });
      }
      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: "COURSE_REJECTED",
        entityType: "Course",
        entityId: updated.id,
        metadata: { reason: cleanReason },
      });
      return { ...updated, price: Number(updated.price) };
    });
  },

  // News CRUD & Moderation
  async listNews() {
    return prisma.newsArticle.findMany({
      orderBy: [{ isPinned: "desc" }, { createdAt: "desc" }],
    });
  },

  async createNews(adminUserId: string, body: unknown) {
    const payload = newsPayloadSchema.parse(body);
    const slug = payload.slug || `${toSlug(payload.title)}-${randomUUID().slice(0, 4)}`;
    const scheduledAt = payload.scheduledAt ? new Date(payload.scheduledAt) : null;
    if (scheduledAt && Number.isNaN(scheduledAt.getTime())) {
      throw new AppError("Invalid scheduled publication date.", 400);
    }

    const publishedAt =
      payload.status === "PUBLISHED" ? scheduledAt ?? new Date() : null;

    const created = await prisma.newsArticle.create({
      data: {
        slug,
        title: payload.title,
        excerpt: payload.excerpt,
        content: payload.content,
        category: payload.category,
        author: payload.author,
        authorDesignation: payload.authorDesignation || "Editorial Board",
        coverImage: payload.coverImage || null,
        readingTime: payload.readingTime,
        status: payload.status as PublishStatus,
        isFeatured: payload.isFeatured,
        isPinned: payload.isPinned,
        scheduledAt,
        seoTitle: payload.seoTitle || null,
        seoDescription: payload.seoDescription || null,
        publishedAt,
      },
    });
    await recordAuditLog(prisma, {
      actorUserId: adminUserId,
      action: "NEWS_CREATED",
      entityType: "NewsArticle",
      entityId: created.id,
      metadata: { title: created.title },
    });
    return created;
  },

  async updateNews(adminUserId: string, articleId: string, body: unknown) {
    const payload = newsPayloadSchema.partial().parse(body);
    const existing = await prisma.newsArticle.findUnique({
      where: { id: articleId },
    });
    if (!existing) throw new AppError("Article not found", 404);

    const scheduledAt =
      payload.scheduledAt !== undefined
        ? payload.scheduledAt
          ? new Date(payload.scheduledAt)
          : null
        : existing.scheduledAt;

    const updated = await prisma.newsArticle.update({
      where: { id: articleId },
      data: {
        ...(payload.title !== undefined ? { title: payload.title } : {}),
        ...(payload.excerpt !== undefined ? { excerpt: payload.excerpt } : {}),
        ...(payload.content !== undefined ? { content: payload.content } : {}),
        ...(payload.category !== undefined
          ? { category: payload.category }
          : {}),
        ...(payload.author !== undefined ? { author: payload.author } : {}),
        ...(payload.authorDesignation !== undefined
          ? { authorDesignation: payload.authorDesignation || null }
          : {}),
        ...(payload.coverImage !== undefined
          ? { coverImage: payload.coverImage || null }
          : {}),
        ...(payload.readingTime !== undefined
          ? { readingTime: payload.readingTime }
          : {}),
        ...(payload.scheduledAt !== undefined ? { scheduledAt } : {}),
        ...(payload.status !== undefined
          ? {
              status: payload.status as PublishStatus,
              publishedAt:
                payload.status === "PUBLISHED"
                  ? scheduledAt ?? existing.publishedAt ?? new Date()
                  : existing.publishedAt,
            }
          : {}),
        ...(payload.isFeatured !== undefined
          ? { isFeatured: payload.isFeatured }
          : {}),
        ...(payload.isPinned !== undefined
          ? { isPinned: payload.isPinned }
          : {}),
        ...(payload.seoTitle !== undefined
          ? { seoTitle: payload.seoTitle || null }
          : {}),
        ...(payload.seoDescription !== undefined
          ? { seoDescription: payload.seoDescription || null }
          : {}),
      },
    });
    await recordAuditLog(prisma, {
      actorUserId: adminUserId,
      action: "NEWS_UPDATED",
      entityType: "NewsArticle",
      entityId: updated.id,
    });
    return updated;
  },

  async approveNews(
    adminUserId: string,
    articleId: string,
    body?: { scheduledAt?: string | null; isFeatured?: boolean; isPinned?: boolean }
  ) {
    const existing = await prisma.newsArticle.findUnique({
      where: { id: articleId },
    });
    if (!existing) throw new AppError("Article not found", 404);

    const now = new Date();
    const scheduledAt = body?.scheduledAt ? new Date(body.scheduledAt) : null;
    if (scheduledAt && Number.isNaN(scheduledAt.getTime())) {
      throw new AppError("Invalid scheduled publication time.", 400);
    }

    const isImmediate = !scheduledAt || scheduledAt.getTime() <= now.getTime();
    const publishedAt = isImmediate ? now : scheduledAt;

    return prisma.$transaction(async (tx) => {
      const updated = await tx.newsArticle.update({
        where: { id: articleId },
        data: {
          status: "PUBLISHED",
          scheduledAt,
          publishedAt,
          reviewedAt: now,
          reviewedByAdminId: adminUserId,
          rejectionReason: null,
          ...(body?.isFeatured !== undefined ? { isFeatured: body.isFeatured } : {}),
          ...(body?.isPinned !== undefined ? { isPinned: body.isPinned } : {}),
        },
      });

      if (existing.authorUserId) {
        await createNotification(tx, {
          userId: existing.authorUserId,
          type: "SYSTEM",
          title: isImmediate
            ? "News Article Published"
            : "News Article Scheduled",
          message: isImmediate
            ? `Your article "${updated.title}" has been approved and published.`
            : `Your article "${updated.title}" is approved and scheduled for ${scheduledAt!.toLocaleString("en-IN")}.`,
          link: `/news/${updated.slug}`,
          entityType: "NewsArticle",
          entityId: updated.id,
        });
      }

      if (isImmediate) {
        const eligibleReaders = await tx.user.findMany({
          where: {
            status: "ACTIVE",
            ...(existing.authorUserId ? { id: { not: existing.authorUserId } } : {}),
            subscriptions: {
              some: {
                status: "ACTIVE",
                revokedAt: null,
                startsAt: { lte: now },
                endsAt: { gt: now },
                newsPostAccessSnapshot: true,
              },
            },
          },
          select: { id: true },
          take: 50,
        });
        for (const u of eligibleReaders) {
          await createNotification(tx, {
            userId: u.id,
            type: "SYSTEM",
            title: "New Healthcare News Published",
            message: `${updated.title} (${updated.category})`,
            link: `/news/${updated.slug}`,
            entityType: "NewsArticle",
            entityId: updated.id,
          });
        }
      }

      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: "NEWS_APPROVED",
        entityType: "NewsArticle",
        entityId: updated.id,
        metadata: { scheduledAt: scheduledAt?.toISOString() ?? null },
      });

      return updated;
    });
  },

  async rejectNews(adminUserId: string, articleId: string, reason: string) {
    const cleanReason = reason?.trim();
    if (!cleanReason || cleanReason.length < 5) {
      throw new AppError("Rejection reason (at least 5 characters) is required.", 400);
    }
    const existing = await prisma.newsArticle.findUnique({
      where: { id: articleId },
    });
    if (!existing) throw new AppError("Article not found", 404);

    return prisma.$transaction(async (tx) => {
      const updated = await tx.newsArticle.update({
        where: { id: articleId },
        data: {
          status: "REJECTED",
          reviewedAt: new Date(),
          reviewedByAdminId: adminUserId,
          rejectionReason: cleanReason,
        },
      });

      if (existing.authorUserId) {
        await createNotification(tx, {
          userId: existing.authorUserId,
          type: "SYSTEM",
          title: "News Article Revision Requested",
          message: `"${updated.title}" was not approved: ${cleanReason}`,
          link: "/job-seeker/news",
          entityType: "NewsArticle",
          entityId: updated.id,
        });
      }

      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: "NEWS_REJECTED",
        entityType: "NewsArticle",
        entityId: updated.id,
        metadata: { reason: cleanReason },
      });

      return updated;
    });
  },

  // Plans, Subscriptions & Payments
  async listPlans() {
    const plans = await prisma.membershipPlan.findMany({
      orderBy: [{ audience: "asc" }, { durationMonths: "asc" }, { price: "asc" }],
      include: { _count: { select: { subscriptions: true } } },
    });
    return plans.map((p) => ({
      ...p,
      price: Number(p.price),
      monthlyPrice: Number(p.monthlyPrice),
      yearlyPrice: Number(p.yearlyPrice),
      jobPostLimit: p.jobPostLimit ?? 0,
      subscriptionsCount: p._count.subscriptions,
    }));
  },

  async createPlan(adminUserId: string, body: unknown) {
    const payload = planPayloadSchema.parse(body);
    const resolvedPrice =
      payload.price ?? payload.monthlyPrice ?? payload.yearlyPrice ?? 0;
    const code =
      payload.code ||
      `${payload.audience}_${toSlug(payload.name).toUpperCase().replace(/-/g, "_")}`;

    const created = await prisma.membershipPlan.create({
      data: {
        code,
        name: payload.name,
        audience: payload.audience as UserRole,
        description: payload.description,
        price: resolvedPrice,
        durationMonths: payload.durationMonths,
        monthlyPrice: payload.monthlyPrice ?? resolvedPrice,
        yearlyPrice: payload.yearlyPrice ?? resolvedPrice,
        currency: payload.currency,
        applicationLimit: payload.isUnlimitedApplications
          ? 0
          : payload.applicationLimit,
        isUnlimitedApplications: payload.isUnlimitedApplications,
        jobPostLimit: payload.isUnlimitedJobPosts
          ? 0
          : (payload.jobPostLimit ?? 0),
        isUnlimitedJobPosts: payload.isUnlimitedJobPosts,
        talentSearchAccess: payload.talentSearchAccess,
        talentSearchLimit: payload.talentSearchLimit ?? null,
        viewApplicantsAccess: payload.viewApplicantsAccess,
        chatAccess: payload.chatAccess,
        newsPostAccess: payload.newsPostAccess,
        portfolioAccess: payload.portfolioAccess,
        featuredProfileAccess: payload.featuredProfileAccess,
        featuredJobAccess: payload.featuredJobAccess,
        features: payload.features,
        isActive: payload.isActive,
        isPopular: payload.isPopular,
      },
    });
    await recordAuditLog(prisma, {
      actorUserId: adminUserId,
      action: "PLAN_CREATED",
      entityType: "MembershipPlan",
      entityId: created.id,
      metadata: { code: created.code },
    });
    return {
      ...created,
      price: Number(created.price),
      monthlyPrice: Number(created.monthlyPrice),
      yearlyPrice: Number(created.yearlyPrice),
    };
  },

  async updatePlan(adminUserId: string, planId: string, body: unknown) {
    const payload = planPayloadSchema.partial().parse(body);
    const resolvedPrice =
      payload.price !== undefined ? payload.price : payload.monthlyPrice;

    const updated = await prisma.membershipPlan.update({
      where: { id: planId },
      data: {
        ...(payload.name !== undefined ? { name: payload.name } : {}),
        ...(payload.description !== undefined
          ? { description: payload.description }
          : {}),
        ...(resolvedPrice !== undefined
          ? {
              price: resolvedPrice,
              monthlyPrice: payload.monthlyPrice ?? resolvedPrice,
              yearlyPrice: payload.yearlyPrice ?? resolvedPrice,
            }
          : {
              ...(payload.monthlyPrice !== undefined
                ? { monthlyPrice: payload.monthlyPrice }
                : {}),
              ...(payload.yearlyPrice !== undefined
                ? { yearlyPrice: payload.yearlyPrice }
                : {}),
            }),
        ...(payload.durationMonths !== undefined
          ? { durationMonths: payload.durationMonths }
          : {}),
        ...(payload.applicationLimit !== undefined
          ? { applicationLimit: payload.applicationLimit }
          : {}),
        ...(payload.isUnlimitedApplications !== undefined
          ? { isUnlimitedApplications: payload.isUnlimitedApplications }
          : {}),
        ...(payload.jobPostLimit !== undefined
          ? { jobPostLimit: payload.jobPostLimit ?? 0 }
          : {}),
        ...(payload.isUnlimitedJobPosts !== undefined
          ? { isUnlimitedJobPosts: payload.isUnlimitedJobPosts }
          : {}),
        ...(payload.talentSearchAccess !== undefined
          ? { talentSearchAccess: payload.talentSearchAccess }
          : {}),
        ...(payload.talentSearchLimit !== undefined
          ? { talentSearchLimit: payload.talentSearchLimit }
          : {}),
        ...(payload.viewApplicantsAccess !== undefined
          ? { viewApplicantsAccess: payload.viewApplicantsAccess }
          : {}),
        ...(payload.chatAccess !== undefined
          ? { chatAccess: payload.chatAccess }
          : {}),
        ...(payload.newsPostAccess !== undefined
          ? { newsPostAccess: payload.newsPostAccess }
          : {}),
        ...(payload.portfolioAccess !== undefined
          ? { portfolioAccess: payload.portfolioAccess }
          : {}),
        ...(payload.featuredProfileAccess !== undefined
          ? { featuredProfileAccess: payload.featuredProfileAccess }
          : {}),
        ...(payload.featuredJobAccess !== undefined
          ? { featuredJobAccess: payload.featuredJobAccess }
          : {}),
        ...(payload.features !== undefined
          ? { features: payload.features }
          : {}),
        ...(payload.isActive !== undefined
          ? { isActive: payload.isActive }
          : {}),
        ...(payload.isPopular !== undefined
          ? { isPopular: payload.isPopular }
          : {}),
      },
    });
    await recordAuditLog(prisma, {
      actorUserId: adminUserId,
      action: "PLAN_UPDATED",
      entityType: "MembershipPlan",
      entityId: updated.id,
    });
    return {
      ...updated,
      price: Number(updated.price),
      monthlyPrice: Number(updated.monthlyPrice),
      yearlyPrice: Number(updated.yearlyPrice),
    };
  },

  async listSubscriptions() {
    const rows = await prisma.subscription.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        user: { select: { id: true, fullName: true, email: true, role: true } },
        plan: { select: { id: true, name: true, code: true } },
      },
    });
    return rows.map((s) => ({
      ...s,
      pricePaid: Number(s.pricePaid),
      priceSnapshot: Number(s.priceSnapshot),
    }));
  },

  async updateSubscriptionStatus(
    adminUserId: string,
    subscriptionId: string,
    body: unknown
  ) {
    const payload = subscriptionStatusSchema.parse(body);
    const existing = await prisma.subscription.findUnique({
      where: { id: subscriptionId },
    });
    if (!existing) {
      throw new AppError("Subscription not found", 404);
    }

    const now = new Date();
    const updated = await prisma.subscription.update({
      where: { id: subscriptionId },
      data:
        payload.status === "REVOKED"
          ? { status: "REVOKED", revokedAt: now }
          : { status: "CANCELLED", cancelledAt: now },
    });

    await recordAuditLog(prisma, {
      actorUserId: adminUserId,
      action:
        payload.status === "REVOKED"
          ? "SUBSCRIPTION_REVOKED"
          : "SUBSCRIPTION_CANCELLED",
      entityType: "Subscription",
      entityId: updated.id,
      metadata: { reason: payload.reason ?? null },
    });

    return {
      ...updated,
      pricePaid: Number(updated.pricePaid),
      priceSnapshot: Number(updated.priceSnapshot),
    };
  },

  async listPayments() {
    const rows = await prisma.payment.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        user: { select: { id: true, fullName: true, email: true, role: true } },
        subscription: {
          select: { billingCycle: true, plan: { select: { name: true } } },
        },
      },
    });
    return rows.map((p) => ({ ...p, amount: Number(p.amount) }));
  },

  // Content & Platform Settings
  async listContentSections() {
    return prisma.contentSection.findMany({ orderBy: { key: "asc" } });
  },

  async upsertContentSection(adminUserId: string, body: unknown) {
    const payload = contentSectionSchema.parse(body);
    const saved = await prisma.contentSection.upsert({
      where: { key: payload.key },
      create: {
        key: payload.key,
        title: payload.title,
        subtitle: payload.subtitle ?? null,
        body: payload.body ?? null,
        ...(payload.data !== undefined
          ? { data: payload.data as Prisma.InputJsonValue }
          : {}),
        isActive: payload.isActive,
      },
      update: {
        title: payload.title,
        subtitle: payload.subtitle ?? null,
        body: payload.body ?? null,
        ...(payload.data !== undefined
          ? { data: payload.data as Prisma.InputJsonValue }
          : {}),
        isActive: payload.isActive,
      },
    });
    await recordAuditLog(prisma, {
      actorUserId: adminUserId,
      action: "CONTENT_SECTION_SAVED",
      entityType: "ContentSection",
      entityId: saved.id,
      metadata: { key: saved.key },
    });
    return saved;
  },

  async listPlatformSettings() {
    return prisma.platformSetting.findMany({ orderBy: { key: "asc" } });
  },

  async upsertPlatformSetting(adminUserId: string, body: unknown) {
    const payload = platformSettingSchema.parse(body);
    const saved = await prisma.platformSetting.upsert({
      where: { key: payload.key },
      create: {
        key: payload.key,
        value: payload.value,
        description: payload.description ?? null,
      },
      update: {
        value: payload.value,
        description: payload.description ?? null,
      },
    });
    await recordAuditLog(prisma, {
      actorUserId: adminUserId,
      action: "PLATFORM_SETTING_UPDATED",
      entityType: "PlatformSetting",
      entityId: saved.id,
      metadata: { key: saved.key },
    });
    return saved;
  },

  async listAuditLogs(query: {
    entityType?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Number(query.page) || 1;
    const limit = Math.min(Number(query.limit) || 30, 100);
    const search = query.search?.trim();

    const where: Prisma.AuditLogWhereInput = {
      ...(query.entityType ? { entityType: query.entityType } : {}),
      ...(search
        ? {
          OR: [
            { action: { contains: search } },
            { entityType: { contains: search } },
            { entityId: { contains: search } },
            { actor: { fullName: { contains: search } } },
            { actor: { email: { contains: search } } },
          ],
        }
        : {}),
    };

    const SENSITIVE_KEY_PATTERN =
      /password|token|secret|session|cookie|authorization|apikey|api_key|databaseurl|database_url|privatekey|private_key/i;

    const redactMetadata = (val: unknown): unknown => {
      if (val === null || val === undefined) return val;
      if (Array.isArray(val)) return val.map(redactMetadata);
      if (typeof val === "object") {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
          if (SENSITIVE_KEY_PATTERN.test(k)) {
            out[k] = "[REDACTED]";
          } else {
            out[k] = redactMetadata(v);
          }
        }
        return out;
      }
      return val;
    };

    const [rows, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          actor: { select: { fullName: true, email: true, role: true } },
        },
      }),
      prisma.auditLog.count({ where }),
    ]);

    const items = rows.map((row) => ({
      ...row,
      metadata: redactMetadata(row.metadata),
    }));

    return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
  },

  async getReports(query: { from?: string; to?: string }) {
    const dateFilter: Prisma.DateTimeFilter = {};
    if (query.from && !Number.isNaN(Date.parse(query.from))) {
      dateFilter.gte = new Date(query.from);
    }
    if (query.to && !Number.isNaN(Date.parse(query.to))) {
      const toDate = new Date(query.to);
      if (/^\d{4}-\d{2}-\d{2}$/.test(query.to.trim())) {
        toDate.setUTCHours(23, 59, 59, 999);
      }
      dateFilter.lte = toDate;
    }
    const hasDate = Object.keys(dateFilter).length > 0;

    const [
      usersByRole,
      jobsByStatus,
      appsByStatus,
      verificationsByStatus,
      confirmedPayments,
      subscriptionsByStatus,
    ] = await Promise.all([
      prisma.user.groupBy({
        by: ["role"],
        where: hasDate ? { createdAt: dateFilter } : undefined,
        orderBy: { role: "asc" },
        _count: { _all: true },
      }),
      prisma.job.groupBy({
        by: ["status"],
        where: hasDate ? { createdAt: dateFilter } : undefined,
        orderBy: { status: "asc" },
        _count: { _all: true },
      }),
      prisma.jobApplication.groupBy({
        by: ["status"],
        where: hasDate ? { appliedAt: dateFilter } : undefined,
        orderBy: { status: "asc" },
        _count: { _all: true },
      }),
      prisma.credentialDocument.groupBy({
        by: ["status"],
        where: hasDate ? { createdAt: dateFilter } : undefined,
        orderBy: { status: "asc" },
        _count: { _all: true },
      }),
      prisma.payment.aggregate({
        where: {
          status: "CONFIRMED",
          ...(hasDate ? { paidAt: dateFilter } : {}),
        },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      prisma.subscription.groupBy({
        by: ["status"],
        where: hasDate ? { createdAt: dateFilter } : undefined,
        orderBy: { status: "asc" },
        _count: { _all: true },
      }),
    ]);

    const toRecord = <T extends string>(
      rows: Array<Record<string, unknown>>
    ) => {
      const out: Record<string, number> = {};
      for (const r of rows) {
        const key = Object.values(r).find(
          (v) => typeof v === "string"
        ) as T | undefined;
        const cnt = r._count as { _all?: number } | undefined;
        if (key) out[key] = cnt?._all ?? 0;
      }
      return out;
    };

    return {
      usersByRole: toRecord(usersByRole),
      jobsByStatus: toRecord(jobsByStatus),
      applicationsByStatus: toRecord(appsByStatus),
      verificationsByStatus: toRecord(verificationsByStatus),
      subscriptionsByStatus: toRecord(subscriptionsByStatus),
      confirmedPayments: {
        count: confirmedPayments._count._all,
        totalAmount: Number(confirmedPayments._sum.amount ?? 0),
      },
    };
  },

  async listUserReports(query: { status?: string; page?: number; limit?: number }) {
    const page = Number(query.page) || 1;
    const limit = Math.min(Number(query.limit) || 20, 50);
    const where: Prisma.UserReportWhereInput = query.status
      ? { status: query.status as "OPEN" | "UNDER_REVIEW" | "RESOLVED" | "DISMISSED" }
      : {};

    const [items, total] = await Promise.all([
      prisma.userReport.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          reason: true,
          description: true,
          status: true,
          adminNotes: true,
          reviewedAt: true,
          createdAt: true,
          conversationId: true,
          reported: { select: { id: true, fullName: true, email: true, role: true, status: true } },
          reviewedBy: { select: { id: true, fullName: true } },
        },
      }),
      prisma.userReport.count({ where }),
    ]);

    return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
  },

  async reviewUserReport(
    adminUserId: string,
    reportId: string,
    body: unknown
  ) {
    const payload = z
      .object({
        status: z.enum(["UNDER_REVIEW", "RESOLVED", "DISMISSED"]),
        adminNotes: z.string().trim().max(1000).optional(),
      })
      .parse(body);

    return prisma.$transaction(async (tx) => {
      const existing = await tx.userReport.findUnique({ where: { id: reportId } });
      if (!existing) throw new AppError("Report not found", 404);

      const updated = await tx.userReport.update({
        where: { id: reportId },
        data: {
          status: payload.status,
          adminNotes: payload.adminNotes ?? existing.adminNotes,
          reviewedByAdminId: adminUserId,
          reviewedAt: new Date(),
        },
      });

      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: "USER_REPORT_REVIEWED",
        entityType: "UserReport",
        entityId: reportId,
        metadata: {
          status: payload.status,
          reportedUserId: existing.reportedUserId,
        },
      });

      return updated;
    });
  },
};
