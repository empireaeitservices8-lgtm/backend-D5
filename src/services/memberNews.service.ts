import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "../config/database";
import { Prisma } from "../generated/prisma/client";
import { AppError } from "../utils/AppError";
import { optimizeAndUploadImage } from "../utils/cloudinaryUpload";
import { entitlementService } from "./entitlement.service";
import { createNotification } from "./notification.service";

export const MEMBER_NEWS_CATEGORIES = [
  "Healthcare Policy",
  "Medical Research",
  "Hospital News",
  "Career Tips",
  "General Healthcare News",
] as const;

const createSubmissionSchema = z.object({
  title: z.string().trim().min(5, "Title must be at least 5 characters").max(255),
  category: z.string().trim().min(2, "Category is required").max(100),
  summary: z.string().trim().min(10, "Summary must be at least 10 characters").max(1000),
  content: z.string().trim().min(25, "Article content must be at least 25 characters").max(20000),
  coverImage: z.string().trim().max(1000).optional().nullable(),
  submitNow: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .optional()
    .transform((v) => v === true || v === "true"),
});

const updateSubmissionSchema = createSubmissionSchema.partial();

function toSlug(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 70);
}

function estimateReadingTime(content: string): number {
  const words = content.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.min(60, Math.ceil(words / 200)));
}

async function getAuthorIdentity(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      fullName: true,
      role: true,
      status: true,
      jobSeekerProfile: { select: { designation: true } },
      employerProfile: { select: { designation: true, organizationName: true } },
    },
  });
  if (!user || user.status !== "ACTIVE") {
    throw new AppError("Active user account required", 403);
  }
  const designation =
    user.role === "EMPLOYER"
      ? user.employerProfile?.designation ||
        user.employerProfile?.organizationName ||
        "Healthcare Employer"
      : user.jobSeekerProfile?.designation || "Healthcare Professional";

  return {
    userId: user.id,
    authorName: user.fullName,
    authorDesignation: designation,
  };
}

async function notifyAdminsOfSubmission(
  tx: Prisma.TransactionClient,
  title: string,
  authorName: string,
  articleId: string
) {
  const admins = await tx.user.findMany({
    where: { role: "ADMIN", status: "ACTIVE" },
    select: { id: true },
  });
  for (const admin of admins) {
    await createNotification(tx, {
      userId: admin.id,
      type: "SYSTEM",
      title: "New Healthcare News Submission",
      message: `${authorName} submitted "${title}" for editorial approval.`,
      link: "/admin/news",
      entityType: "NewsArticle",
      entityId: articleId,
    });
  }
}

export const memberNewsService = {
  async listMySubmissions(userId: string) {
    const rows = await prisma.newsArticle.findMany({
      where: { authorUserId: userId },
      orderBy: [{ updatedAt: "desc" }],
    });
    return rows.map((a) => ({
      ...a,
      publishedAt: a.publishedAt?.toISOString() ?? null,
      submittedAt: a.submittedAt?.toISOString() ?? null,
      scheduledAt: a.scheduledAt?.toISOString() ?? null,
      reviewedAt: a.reviewedAt?.toISOString() ?? null,
      createdAt: a.createdAt.toISOString(),
      updatedAt: a.updatedAt.toISOString(),
    }));
  },

  async createSubmission(
    userId: string,
    body: unknown,
    file?: Express.Multer.File
  ) {
    await entitlementService.assertCapability(prisma, userId, "newsPostAccess");
    const author = await getAuthorIdentity(userId);
    const payload = createSubmissionSchema.parse(body);

    let coverImage = payload.coverImage || null;
    if (file?.buffer?.length) {
      coverImage = await optimizeAndUploadImage({
        buffer: file.buffer,
        publicId: `d5-connect/news-covers/${userId}/${randomUUID()}`,
        width: 1400,
        height: 800,
      });
    }

    const status = payload.submitNow ? "PENDING_APPROVAL" : "DRAFT";
    const now = new Date();
    const slug = `${toSlug(payload.title) || "healthcare-news"}-${randomUUID().slice(0, 6)}`;

    const created = await prisma.$transaction(async (tx) => {
      const article = await tx.newsArticle.create({
        data: {
          slug,
          authorUserId: author.userId,
          author: author.authorName,
          authorDesignation: author.authorDesignation,
          title: payload.title,
          excerpt: payload.summary,
          content: payload.content,
          category: payload.category,
          coverImage,
          readingTime: estimateReadingTime(payload.content),
          status,
          submittedAt: payload.submitNow ? now : null,
          isFeatured: false,
          isPinned: false,
        },
      });

      if (payload.submitNow) {
        await notifyAdminsOfSubmission(tx, article.title, author.authorName, article.id);
      }
      return article;
    });

    return {
      ...created,
      submittedAt: created.submittedAt?.toISOString() ?? null,
      createdAt: created.createdAt.toISOString(),
    };
  },

  async updateSubmission(
    userId: string,
    articleId: string,
    body: unknown,
    file?: Express.Multer.File
  ) {
    await entitlementService.assertCapability(prisma, userId, "newsPostAccess");
    const author = await getAuthorIdentity(userId);
    const payload = updateSubmissionSchema.parse(body);

    const existing = await prisma.newsArticle.findFirst({
      where: { id: articleId, authorUserId: userId },
    });
    if (!existing) {
      throw new AppError("Article submission not found", 404);
    }
    if (existing.status !== "DRAFT" && existing.status !== "REJECTED") {
      throw new AppError(
        "Only draft or rejected submissions can be edited before review.",
        400
      );
    }

    let coverImage: string | null | undefined = payload.coverImage;
    if (file?.buffer?.length) {
      coverImage = await optimizeAndUploadImage({
        buffer: file.buffer,
        publicId: `d5-connect/news-covers/${userId}/${randomUUID()}`,
        width: 1400,
        height: 800,
      });
    }

    const now = new Date();
    const nextStatus = payload.submitNow ? "PENDING_APPROVAL" : existing.status;

    const updated = await prisma.$transaction(async (tx) => {
      const article = await tx.newsArticle.update({
        where: { id: existing.id },
        data: {
          ...(payload.title !== undefined ? { title: payload.title } : {}),
          ...(payload.category !== undefined ? { category: payload.category } : {}),
          ...(payload.summary !== undefined ? { excerpt: payload.summary } : {}),
          ...(payload.content !== undefined
            ? {
                content: payload.content,
                readingTime: estimateReadingTime(payload.content),
              }
            : {}),
          ...(coverImage !== undefined ? { coverImage } : {}),
          status: nextStatus,
          ...(payload.submitNow
            ? {
                submittedAt: now,
                rejectionReason: null,
              }
            : {}),
        },
      });

      if (payload.submitNow) {
        await notifyAdminsOfSubmission(tx, article.title, author.authorName, article.id);
      }
      return article;
    });

    return {
      ...updated,
      submittedAt: updated.submittedAt?.toISOString() ?? null,
      updatedAt: updated.updatedAt.toISOString(),
    };
  },

  async submitForApproval(userId: string, articleId: string) {
    await entitlementService.assertCapability(prisma, userId, "newsPostAccess");
    const author = await getAuthorIdentity(userId);

    const existing = await prisma.newsArticle.findFirst({
      where: { id: articleId, authorUserId: userId },
    });
    if (!existing) {
      throw new AppError("Article submission not found", 404);
    }
    if (existing.status !== "DRAFT" && existing.status !== "REJECTED") {
      throw new AppError("Article is already submitted or published.", 400);
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.newsArticle.update({
        where: { id: existing.id },
        data: {
          status: "PENDING_APPROVAL",
          submittedAt: new Date(),
          rejectionReason: null,
        },
      });
      await notifyAdminsOfSubmission(tx, updated.title, author.authorName, updated.id);
      return updated;
    });
  },

  async listBookmarks(userId: string, query: { page?: number; limit?: number } = {}) {
    const page = Number(query.page) || 1;
    const limit = Math.min(Number(query.limit) || 20, 50);
    const now = new Date();

    const where: Prisma.NewsBookmarkWhereInput = {
      userId,
      article: {
        status: "PUBLISHED",
        OR: [{ scheduledAt: null }, { scheduledAt: { lte: now } }],
      },
    };

    const [rows, total] = await Promise.all([
      prisma.newsBookmark.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: { article: true },
      }),
      prisma.newsBookmark.count({ where }),
    ]);

    return {
      items: rows.map((b) => ({
        bookmarkId: b.id,
        savedAt: b.createdAt.toISOString(),
        article: {
          id: b.article.id,
          slug: b.article.slug,
          title: b.article.title,
          excerpt: b.article.excerpt,
          category: b.article.category,
          author: b.article.author,
          authorDesignation: b.article.authorDesignation ?? undefined,
          coverImage: b.article.coverImage ?? undefined,
          readingTime: b.article.readingTime,
          isFeatured: b.article.isFeatured,
          isPinned: b.article.isPinned,
          viewCount: b.article.viewCount,
          publishedAt: (b.article.publishedAt ?? b.article.createdAt).toISOString(),
        },
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async bookmarkArticle(userId: string, articleId: string) {
    const now = new Date();
    const article = await prisma.newsArticle.findFirst({
      where: {
        id: articleId,
        status: "PUBLISHED",
        OR: [{ scheduledAt: null }, { scheduledAt: { lte: now } }],
      },
      select: { id: true },
    });
    if (!article) {
      throw new AppError("Published article not found", 404);
    }

    await prisma.newsBookmark.upsert({
      where: { articleId_userId: { articleId, userId } },
      update: {},
      create: { articleId, userId },
    });

    return { bookmarked: true };
  },

  async removeBookmark(userId: string, articleId: string) {
    await prisma.newsBookmark.deleteMany({
      where: { articleId, userId },
    });
    return { bookmarked: false };
  },
};

