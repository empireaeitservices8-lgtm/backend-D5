import { z } from "zod";
import { prisma } from "../config/database";
import {
  Prisma,
  type ReviewModerationStatus,
  type ReviewReportStatus,
  type UserReportReason,
} from "../generated/prisma/client";
import { AppError } from "../utils/AppError";
import { createNotification } from "./notification.service";
import { recordAuditLog } from "./audit.service";

export interface RatingAggregate {
  averageRating: number;
  reviewCount: number;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
}

const createReviewSchema = z.object({
  jobSeekerId: z.string().uuid("Valid candidate ID is required"),
  rating: z.coerce
    .number()
    .int("Rating must be a whole number from 1 to 5")
    .min(1, "Rating must be at least 1 star")
    .max(5, "Rating cannot exceed 5 stars"),
  comment: z
    .string()
    .trim()
    .max(1500, "Review comment must not exceed 1500 characters")
    .optional(),
});

const reportReviewSchema = z.object({
  reason: z.enum([
    "SPAM",
    "HARASSMENT",
    "INAPPROPRIATE_CONTENT",
    "SCAM_OR_FRAUD",
    "IMPERSONATION",
    "OTHER",
  ]),
  description: z.string().trim().max(1000).optional(),
});

const moderateReviewSchema = z.object({
  status: z.enum(["PUBLISHED", "HIDDEN", "REMOVED"]),
  moderationReason: z.string().trim().max(1000).optional(),
});

const reviewReportActionSchema = z.object({
  status: z.enum(["DISMISSED", "ACTION_TAKEN"]),
  adminNotes: z.string().trim().max(1000).optional(),
  reviewStatus: z.enum(["PUBLISHED", "HIDDEN", "REMOVED"]).optional(),
});

function emptyAggregate(): RatingAggregate {
  return {
    averageRating: 0,
    reviewCount: 0,
    distribution: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
  };
}

export const reviewService = {
  async getAggregatesForProfiles(
    profileIds: string[]
  ): Promise<Map<string, RatingAggregate>> {
    const map = new Map<string, RatingAggregate>();
    if (profileIds.length === 0) return map;

    const rows = await prisma.professionalReview.findMany({
      where: {
        jobSeekerId: { in: profileIds },
        status: "PUBLISHED",
      },
      select: {
        jobSeekerId: true,
        rating: true,
      },
    });

    const sums = new Map<string, number>();
    for (const row of rows) {
      const agg = map.get(row.jobSeekerId) ?? emptyAggregate();
      const clamped = Math.min(5, Math.max(1, row.rating)) as 1 | 2 | 3 | 4 | 5;
      agg.distribution[clamped] += 1;
      agg.reviewCount += 1;
      map.set(row.jobSeekerId, agg);
      sums.set(row.jobSeekerId, (sums.get(row.jobSeekerId) ?? 0) + clamped);
    }

    for (const [id, agg] of map.entries()) {
      const total = sums.get(id) ?? 0;
      agg.averageRating =
        agg.reviewCount > 0 ? Math.round((total / agg.reviewCount) * 10) / 10 : 0;
    }

    return map;
  },

  async getPublicProfileReviews(jobSeekerId: string) {
    const rows = await prisma.professionalReview.findMany({
      where: {
        jobSeekerId,
        status: "PUBLISHED",
      },
      orderBy: { createdAt: "desc" },
      include: {
        employer: {
          select: {
            organizationName: true,
            organizationType: true,
            verificationStatus: true,
          },
        },
      },
    });

    const agg = emptyAggregate();
    let sum = 0;
    for (const row of rows) {
      const star = Math.min(5, Math.max(1, row.rating)) as 1 | 2 | 3 | 4 | 5;
      agg.distribution[star] += 1;
      agg.reviewCount += 1;
      sum += star;
    }
    agg.averageRating =
      agg.reviewCount > 0 ? Math.round((sum / agg.reviewCount) * 10) / 10 : 0;

    return {
      ...agg,
      reviews: rows.map((r) => ({
        id: r.id,
        reviewerName: r.employer.organizationName,
        reviewerRole:
          r.employer.verificationStatus === "VERIFIED"
            ? `Verified ${r.employer.organizationType}`
            : r.employer.organizationType,
        rating: r.rating,
        comment: r.comment ?? "",
        date: r.createdAt.toISOString().slice(0, 10),
        createdAt: r.createdAt.toISOString(),
      })),
    };
  },

  /**
   * Proposed client-pending reviewer policy:
   * Only VERIFIED, ACTIVE employers who have hired the candidate (`status = SELECTED`)
   * may submit a single genuine review (1-5 stars) for that candidate.
   */
  async createEmployerReview(employerUserId: string, body: unknown) {
    const payload = createReviewSchema.parse(body);

    const employer = await prisma.employerProfile.findUnique({
      where: { userId: employerUserId },
      include: { user: { select: { status: true } } },
    });
    if (!employer || employer.user.status !== "ACTIVE") {
      throw new AppError("Active employer account required", 403);
    }
    if (employer.verificationStatus !== "VERIFIED") {
      throw new AppError(
        "Only verified employers may submit candidate reviews.",
        403
      );
    }

    const candidate = await prisma.jobSeekerProfile.findUnique({
      where: { id: payload.jobSeekerId },
      include: { user: { select: { id: true, status: true, fullName: true } } },
    });
    if (!candidate || candidate.user.status !== "ACTIVE") {
      throw new AppError("Candidate profile not found", 404);
    }
    if (candidate.userId === employerUserId) {
      throw new AppError("You cannot review your own profile.", 403);
    }

    const hiredApplication = await prisma.jobApplication.findFirst({
      where: {
        jobSeekerId: candidate.id,
        status: "SELECTED",
        job: { employerId: employer.id },
      },
      orderBy: { updatedAt: "desc" },
      select: { id: true },
    });

    if (!hiredApplication) {
      throw new AppError(
        "Reviews are restricted to verified employers who have selected/hired this candidate.",
        403
      );
    }

    const existing = await prisma.professionalReview.findUnique({
      where: {
        jobSeekerId_employerId: {
          jobSeekerId: candidate.id,
          employerId: employer.id,
        },
      },
      select: { id: true },
    });
    if (existing) {
      throw new AppError(
        "You have already submitted a review for this candidate.",
        409
      );
    }

    try {
      return await prisma.$transaction(async (tx) => {
        const created = await tx.professionalReview.create({
          data: {
            jobSeekerId: candidate.id,
            employerId: employer.id,
            applicationId: hiredApplication.id,
            rating: payload.rating,
            comment: payload.comment || null,
            status: "PUBLISHED",
          },
          include: {
            employer: {
              select: {
                organizationName: true,
                organizationType: true,
              },
            },
          },
        });

        await createNotification(tx, {
          userId: candidate.userId,
          type: "SYSTEM",
          title: "New Professional Review Received",
          message: `${employer.organizationName} rated your work ${payload.rating}/5 stars.`,
          link: `/professionals/${candidate.id}`,
          entityType: "ProfessionalReview",
          entityId: created.id,
        });

        await recordAuditLog(tx, {
          actorUserId: employerUserId,
          action: "PROFESSIONAL_REVIEW_CREATED",
          entityType: "ProfessionalReview",
          entityId: created.id,
          metadata: {
            jobSeekerId: candidate.id,
            rating: payload.rating,
            applicationId: hiredApplication.id,
          },
        });

        return {
          id: created.id,
          jobSeekerId: created.jobSeekerId,
          rating: created.rating,
          comment: created.comment ?? "",
          status: created.status,
          reviewerName: created.employer.organizationName,
          reviewerRole: created.employer.organizationType,
          createdAt: created.createdAt.toISOString(),
        };
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new AppError(
          "You have already submitted a review for this candidate.",
          409
        );
      }
      throw error;
    }
  },

  async listEmployerReviews(employerUserId: string) {
    const employer = await prisma.employerProfile.findUnique({
      where: { userId: employerUserId },
      select: { id: true, verificationStatus: true },
    });
    if (!employer) {
      throw new AppError("Employer profile not found", 404);
    }

    const [submitted, hiredApps] = await Promise.all([
      prisma.professionalReview.findMany({
        where: { employerId: employer.id },
        orderBy: { createdAt: "desc" },
        include: {
          jobSeeker: {
            select: {
              id: true,
              designation: true,
              user: { select: { fullName: true } },
            },
          },
        },
      }),
      prisma.jobApplication.findMany({
        where: {
          status: "SELECTED",
          job: { employerId: employer.id },
        },
        select: {
          id: true,
          jobSeekerId: true,
          job: { select: { title: true } },
          jobSeeker: {
            select: {
              id: true,
              designation: true,
              user: { select: { fullName: true } },
            },
          },
        },
      }),
    ]);

    const reviewedIds = new Set(submitted.map((r) => r.jobSeekerId));
    const eligibleMap = new Map<
      string,
      {
        jobSeekerId: string;
        fullName: string;
        designation: string;
        jobTitle: string;
      }
    >();
    for (const app of hiredApps) {
      if (!reviewedIds.has(app.jobSeekerId) && !eligibleMap.has(app.jobSeekerId)) {
        eligibleMap.set(app.jobSeekerId, {
          jobSeekerId: app.jobSeekerId,
          fullName: app.jobSeeker.user.fullName,
          designation: app.jobSeeker.designation ?? "Healthcare Professional",
          jobTitle: app.job.title,
        });
      }
    }

    return {
      isVerifiedEmployer: employer.verificationStatus === "VERIFIED",
      submittedReviews: submitted.map((r) => ({
        id: r.id,
        jobSeekerId: r.jobSeekerId,
        candidateName: r.jobSeeker.user.fullName,
        candidateDesignation: r.jobSeeker.designation ?? "",
        rating: r.rating,
        comment: r.comment ?? "",
        status: r.status,
        createdAt: r.createdAt.toISOString(),
      })),
      eligibleCandidates: Array.from(eligibleMap.values()),
    };
  },

  async reportReview(reporterUserId: string, reviewId: string, body: unknown) {
    const payload = reportReviewSchema.parse(body);

    const review = await prisma.professionalReview.findUnique({
      where: { id: reviewId },
      select: { id: true, status: true },
    });
    if (!review || review.status !== "PUBLISHED") {
      throw new AppError("Review not found", 404);
    }

    try {
      const report = await prisma.reviewReport.create({
        data: {
          reviewId: review.id,
          reporterUserId,
          reason: payload.reason as UserReportReason,
          description: payload.description || null,
          status: "OPEN",
        },
        select: {
          id: true,
          reviewId: true,
          reason: true,
          status: true,
          createdAt: true,
        },
      });
      return report;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new AppError("You have already reported this review.", 409);
      }
      throw error;
    }
  },

  async listReviewsForAdmin(query: {
    status?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Number(query.page) || 1;
    const limit = Math.min(Number(query.limit) || 20, 50);
    const where: Prisma.ProfessionalReviewWhereInput = query.status
      ? { status: query.status as ReviewModerationStatus }
      : {};

    const [items, total] = await Promise.all([
      prisma.professionalReview.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          jobSeeker: {
            select: {
              id: true,
              designation: true,
              user: { select: { fullName: true } },
            },
          },
          employer: {
            select: {
              id: true,
              organizationName: true,
            },
          },
          reports: {
            where: { status: "OPEN" },
            select: { id: true, reason: true, description: true, createdAt: true },
          },
        },
      }),
      prisma.professionalReview.count({ where }),
    ]);

    return {
      items: items.map((r) => ({
        id: r.id,
        jobSeekerId: r.jobSeekerId,
        candidateName: r.jobSeeker.user.fullName,
        employerName: r.employer.organizationName,
        rating: r.rating,
        comment: r.comment ?? "",
        status: r.status,
        moderationReason: r.moderationReason ?? undefined,
        openReportsCount: r.reports.length,
        openReports: r.reports,
        createdAt: r.createdAt.toISOString(),
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async moderateReviewByAdmin(
    adminUserId: string,
    reviewId: string,
    body: unknown
  ) {
    const payload = moderateReviewSchema.parse(body);
    if (
      (payload.status === "HIDDEN" || payload.status === "REMOVED") &&
      !payload.moderationReason?.trim()
    ) {
      throw new AppError(
        "Moderation reason is required when hiding or removing a review.",
        400
      );
    }

    return prisma.$transaction(async (tx) => {
      const existing = await tx.professionalReview.findUnique({
        where: { id: reviewId },
        include: {
          jobSeeker: { select: { userId: true } },
          employer: { select: { userId: true, organizationName: true } },
        },
      });
      if (!existing) throw new AppError("Review not found", 404);

      const updated = await tx.professionalReview.update({
        where: { id: reviewId },
        data: {
          status: payload.status as ReviewModerationStatus,
          moderationReason: payload.moderationReason?.trim() || null,
          moderatedByAdminId: adminUserId,
          moderatedAt: new Date(),
        },
      });

      if (payload.status !== "PUBLISHED") {
        await tx.reviewReport.updateMany({
          where: { reviewId, status: "OPEN" },
          data: {
            status: "ACTION_TAKEN",
            reviewedByAdminId: adminUserId,
            reviewedAt: new Date(),
            adminNotes: payload.moderationReason?.trim() || "Review moderated",
          },
        });
      }

      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: `REVIEW_MODERATED_${payload.status}`,
        entityType: "ProfessionalReview",
        entityId: reviewId,
        metadata: {
          previousStatus: existing.status,
          nextStatus: payload.status,
          reason: payload.moderationReason || null,
        },
      });

      return updated;
    });
  },

  async reviewReportByAdmin(
    adminUserId: string,
    reportId: string,
    body: unknown
  ) {
    const payload = reviewReportActionSchema.parse(body);

    return prisma.$transaction(async (tx) => {
      const report = await tx.reviewReport.findUnique({
        where: { id: reportId },
      });
      if (!report) throw new AppError("Review report not found", 404);

      const updated = await tx.reviewReport.update({
        where: { id: reportId },
        data: {
          status: payload.status as ReviewReportStatus,
          adminNotes: payload.adminNotes ?? report.adminNotes,
          reviewedByAdminId: adminUserId,
          reviewedAt: new Date(),
        },
      });

      if (payload.reviewStatus && payload.reviewStatus !== "PUBLISHED") {
        await tx.professionalReview.update({
          where: { id: report.reviewId },
          data: {
            status: payload.reviewStatus as ReviewModerationStatus,
            moderationReason: payload.adminNotes || "Moderated from user report",
            moderatedByAdminId: adminUserId,
            moderatedAt: new Date(),
          },
        });
      }

      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: `REVIEW_REPORT_${payload.status}`,
        entityType: "ReviewReport",
        entityId: reportId,
        metadata: {
          reviewId: report.reviewId,
          reviewStatus: payload.reviewStatus ?? null,
        },
      });

      return updated;
    });
  },
};

