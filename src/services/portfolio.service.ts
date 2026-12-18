import { z } from "zod";
import { prisma } from "../config/database";
import { AppError } from "../utils/AppError";
import { entitlementService } from "./entitlement.service";
import { reviewService } from "./review.service";

const portfolioItemSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "Title must be at least 2 characters")
    .max(200, "Title must not exceed 200 characters"),
  category: z.string().trim().max(100).optional(),
  description: z
    .string()
    .trim()
    .min(10, "Description must be at least 10 characters")
    .max(3000, "Description must not exceed 3000 characters"),
  url: z
    .string()
    .trim()
    .max(500)
    .optional()
    .refine(
      (v) => !v || /^https?:\/\//i.test(v),
      "URL must start with http:// or https://"
    ),
  isPublished: z.boolean().optional().default(true),
  sortOrder: z.coerce.number().int().min(0).max(1000).optional().default(0),
});

const portfolioPublishSchema = z.object({
  publish: z.boolean(),
});

async function getJobSeekerPortfolioProfileOrFail(userId: string) {
  const profile = await prisma.jobSeekerProfile.findUnique({
    where: { userId },
    select: { id: true, visibleToEmployers: true },
  });
  if (!profile) {
    throw new AppError("Job seeker profile not found", 404);
  }
  return profile;
}

export const portfolioService = {
  async getMyPortfolio(userId: string) {
    const profile = await prisma.jobSeekerProfile.findUnique({
      where: { userId },
      include: {
        user: { select: { fullName: true } },
        education: { orderBy: { graduationYear: "desc" } },
        workExperience: { orderBy: { startDate: "desc" } },
        certifications: true,
        registrations: true,
        skills: true,
        languages: true,
        portfolioItems: {
          orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
        },
      },
    });
    if (!profile) {
      throw new AppError("Job seeker profile not found", 404);
    }

    const [entitlements, reviewData, connectionCount] = await Promise.all([
      entitlementService.getEffectiveEntitlements(userId),
      reviewService.getPublicProfileReviews(profile.id),
      prisma.professionalConnection.count({
        where: {
          status: "ACCEPTED",
          OR: [{ requesterId: profile.id }, { recipientId: profile.id }],
        },
      }),
    ]);

    return {
      profileId: profile.id,
      fullName: profile.user.fullName,
      profileImage: profile.profileImage ?? "",
      designation: profile.designation ?? "",
      specialty: profile.specialty ?? "",
      summary: profile.professionalSummary ?? "",
      experienceYears: profile.experienceYears,
      location: [profile.city, profile.state, profile.country]
        .filter(Boolean)
        .join(", "),
      isVerified: profile.verificationStatus === "VERIFIED",
      verificationStatus: profile.verificationStatus,
      isPublished: profile.visibleToEmployers && entitlements.portfolioAccess,
      visibleToEmployers: profile.visibleToEmployers,
      connectionCount,
      rating: reviewData.averageRating,
      reviewCount: reviewData.reviewCount,
      ratingDistribution: reviewData.distribution,
      reviews: reviewData.reviews,
      entitlements: {
        planName: entitlements.planName,
        canPublishPortfolio: entitlements.portfolioAccess,
        isFeaturedEligible: entitlements.featuredProfileAccess,
      },
      education: profile.education,
      workExperience: profile.workExperience.map((w) => ({
        id: w.id,
        designation: w.designation,
        organization: w.organization,
        startDate: w.startDate.toISOString().slice(0, 10),
        endDate: w.endDate ? w.endDate.toISOString().slice(0, 10) : undefined,
        currentlyWorking: w.currentlyWorking,
        responsibilities: w.responsibilities ?? "",
      })),
      certifications: profile.certifications,
      registrations: profile.registrations.map((r) => ({
        id: r.id,
        councilName: r.councilName,
        registrationNumber: r.registrationNumber,
        registrationDate: r.registrationDate.toISOString().slice(0, 10),
        expiryDate: r.expiryDate ? r.expiryDate.toISOString().slice(0, 10) : null,
      })),
      skills: profile.skills.map((s) => s.name),
      languages: profile.languages.map((l) => l.language),
      items: profile.portfolioItems.map((i) => ({
        id: i.id,
        title: i.title,
        category: i.category ?? "",
        description: i.description,
        url: i.url ?? "",
        isPublished: i.isPublished,
        sortOrder: i.sortOrder,
        createdAt: i.createdAt.toISOString(),
        updatedAt: i.updatedAt.toISOString(),
      })),
    };
  },

  async createPortfolioItem(userId: string, body: unknown) {
    await entitlementService.assertCapability(
      prisma,
      userId,
      "portfolioAccess",
      "JOB_SEEKER"
    );
    const profile = await getJobSeekerPortfolioProfileOrFail(userId);
    const payload = portfolioItemSchema.parse(body);

    const existingCount = await prisma.portfolioItem.count({
      where: { jobSeekerId: profile.id },
    });
    if (existingCount >= 30) {
      throw new AppError("Maximum limit of 30 portfolio items reached", 400);
    }

    const created = await prisma.portfolioItem.create({
      data: {
        jobSeekerId: profile.id,
        title: payload.title,
        category: payload.category || null,
        description: payload.description,
        url: payload.url || null,
        isPublished: payload.isPublished,
        sortOrder: payload.sortOrder,
      },
    });

    return {
      id: created.id,
      title: created.title,
      category: created.category ?? "",
      description: created.description,
      url: created.url ?? "",
      isPublished: created.isPublished,
      sortOrder: created.sortOrder,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    };
  },

  async updatePortfolioItem(userId: string, itemId: string, body: unknown) {
    await entitlementService.assertCapability(
      prisma,
      userId,
      "portfolioAccess",
      "JOB_SEEKER"
    );
    const profile = await getJobSeekerPortfolioProfileOrFail(userId);
    const payload = portfolioItemSchema.partial().parse(body);

    const existing = await prisma.portfolioItem.findFirst({
      where: { id: itemId, jobSeekerId: profile.id },
    });
    if (!existing) {
      throw new AppError("Portfolio item not found", 404);
    }

    const updated = await prisma.portfolioItem.update({
      where: { id: existing.id },
      data: {
        ...(payload.title !== undefined ? { title: payload.title } : {}),
        ...(payload.category !== undefined
          ? { category: payload.category || null }
          : {}),
        ...(payload.description !== undefined
          ? { description: payload.description }
          : {}),
        ...(payload.url !== undefined ? { url: payload.url || null } : {}),
        ...(payload.isPublished !== undefined
          ? { isPublished: payload.isPublished }
          : {}),
        ...(payload.sortOrder !== undefined
          ? { sortOrder: payload.sortOrder }
          : {}),
      },
    });

    return {
      id: updated.id,
      title: updated.title,
      category: updated.category ?? "",
      description: updated.description,
      url: updated.url ?? "",
      isPublished: updated.isPublished,
      sortOrder: updated.sortOrder,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  },

  async deletePortfolioItem(userId: string, itemId: string) {
    await entitlementService.assertCapability(
      prisma,
      userId,
      "portfolioAccess",
      "JOB_SEEKER"
    );
    const profile = await getJobSeekerPortfolioProfileOrFail(userId);

    const deleted = await prisma.portfolioItem.deleteMany({
      where: { id: itemId, jobSeekerId: profile.id },
    });
    if (deleted.count === 0) {
      throw new AppError("Portfolio item not found", 404);
    }
  },

  async setPublishStatus(userId: string, body: unknown) {
    const { publish } = portfolioPublishSchema.parse(body);
    if (publish) {
      await entitlementService.assertCapability(
        prisma,
        userId,
        "portfolioAccess",
        "JOB_SEEKER"
      );
    }
    const profile = await prisma.jobSeekerProfile.update({
      where: { userId },
      data: { visibleToEmployers: publish },
      select: { id: true, visibleToEmployers: true },
    });
    return {
      profileId: profile.id,
      isPublished: profile.visibleToEmployers,
    };
  },
};

