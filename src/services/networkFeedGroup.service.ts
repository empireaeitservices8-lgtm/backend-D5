import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "../config/database";
import {
  Prisma,
  type NetworkContentStatus,
  type NetworkReportStatus,
  type UserReportReason,
} from "../generated/prisma/client";
import { AppError } from "../utils/AppError";
import { optimizeAndUploadImage } from "../utils/cloudinaryUpload";
import { createNotification } from "./notification.service";
import { recordAuditLog } from "./audit.service";

const DEFAULT_SPECIALTY_GROUPS = [
  {
    slug: "doctors",
    name: "Doctors & Physicians Network",
    specialty: "Doctors",
    description:
      "Peer case discussions, clinical research updates, and hospital career exchanges for physicians and surgeons.",
  },
  {
    slug: "nursing",
    name: "Nursing Leadership & Clinical Care",
    specialty: "Nursing",
    description:
      "Critical care, ICU protocols, shift leadership, and nursing council updates across India.",
  },
  {
    slug: "pharmacy",
    name: "Clinical Pharmacy & Pharmacology",
    specialty: "Pharmacy",
    description:
      "Medication safety, hospital formulary management, and clinical pharmacology collaboration.",
  },
  {
    slug: "laboratory",
    name: "Medical Laboratory & Diagnostics",
    specialty: "Laboratory",
    description:
      "Pathology, microbiology, NABL quality standards, and diagnostic lab best practices.",
  },
  {
    slug: "allied-health",
    name: "Allied Health & Rehabilitation",
    specialty: "Allied Health",
    description:
      "Physiotherapy, occupational therapy, radiology technicians, and multidisciplinary care teams.",
  },
  {
    slug: "hospital-administration",
    name: "Hospital Administration & Healthcare Ops",
    specialty: "Hospital Administration",
    description:
      "NABH quality, hospital operations, medical staffing strategy, and healthcare management.",
  },
];

const feedQuerySchema = z.object({
  scope: z.enum(["CONNECTIONS", "ALL"]).optional().default("CONNECTIONS"),
  groupId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(30).default(10),
});

const createPostSchema = z.object({
  content: z
    .string()
    .trim()
    .min(2, "Post content must be at least 2 characters")
    .max(3000, "Post content must not exceed 3000 characters"),
  groupId: z.string().uuid("Valid group ID required").optional(),
});

const updatePostSchema = z.object({
  content: z
    .string()
    .trim()
    .min(2, "Post content must be at least 2 characters")
    .max(3000, "Post content must not exceed 3000 characters"),
});

const commentSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, "Comment cannot be empty")
    .max(1500, "Comment must not exceed 1500 characters"),
});

const sharePostSchema = z.object({
  content: z
    .string()
    .trim()
    .max(1500, "Share note must not exceed 1500 characters")
    .optional(),
  groupId: z.string().uuid().optional(),
});

const groupQuerySchema = z.object({
  search: z.string().trim().optional(),
  specialty: z.string().trim().optional(),
});

const reportContentSchema = z.object({
  targetType: z.enum(["POST", "COMMENT"]),
  targetId: z.string().uuid("Valid content ID is required"),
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

const adminGroupCreateSchema = z.object({
  name: z.string().trim().min(3).max(150),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .regex(/^[a-z0-9-]+$/, "Slug must contain lowercase letters, numbers, or hyphens"),
  specialty: z.string().trim().min(2).max(120),
  description: z.string().trim().min(10).max(2000),
  isActive: z.boolean().optional().default(true),
});

const adminGroupUpdateSchema = adminGroupCreateSchema.partial();

const moderateContentSchema = z.object({
  status: z.enum(["PUBLISHED", "HIDDEN", "REMOVED"]),
  moderationReason: z.string().trim().max(1000).optional(),
});

const resolveReportSchema = z.object({
  status: z.enum(["DISMISSED", "ACTION_TAKEN"]),
  adminNotes: z.string().trim().max(1000).optional(),
  contentStatus: z.enum(["PUBLISHED", "HIDDEN", "REMOVED"]).optional(),
});

async function getActorProfile(userId: string, requireVerified = false) {
  const profile = await prisma.jobSeekerProfile.findUnique({
    where: { userId },
    include: {
      user: { select: { id: true, fullName: true, status: true } },
    },
  });
  if (!profile || profile.user.status !== "ACTIVE") {
    throw new AppError("Active professional profile required", 403);
  }
  if (requireVerified && profile.verificationStatus !== "VERIFIED") {
    throw new AppError(
      "Verified professional status is required to post, react, comment, or join discussions.",
      403
    );
  }
  return profile;
}

export async function getBlockedUserIdSet(userId: string): Promise<Set<string>> {
  const blocks = await prisma.userBlock.findMany({
    where: {
      OR: [{ blockerUserId: userId }, { blockedUserId: userId }],
    },
    select: { blockerUserId: true, blockedUserId: true },
  });
  const set = new Set<string>();
  for (const b of blocks) {
    set.add(b.blockerUserId === userId ? b.blockedUserId : b.blockerUserId);
  }
  return set;
}

async function notifyUnique(
  tx: Prisma.TransactionClient,
  input: {
    userId: string;
    title: string;
    message: string;
    link: string;
    entityType: string;
    entityId: string;
  }
) {
  const recentDuplicate = await tx.notification.findFirst({
    where: {
      userId: input.userId,
      entityType: input.entityType,
      entityId: input.entityId,
      title: input.title,
      message: input.message,
      createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) },
    },
    select: { id: true },
  });
  if (recentDuplicate) return;

  await createNotification(tx, {
    userId: input.userId,
    type: "SYSTEM",
    title: input.title,
    message: input.message,
    link: input.link,
    entityType: input.entityType,
    entityId: input.entityId,
  });
}

async function ensureDefaultGroupsIfEmpty() {
  const count = await prisma.networkGroup.count();
  if (count > 0) return;

  for (const g of DEFAULT_SPECIALTY_GROUPS) {
    await prisma.networkGroup.upsert({
      where: { slug: g.slug },
      create: {
        slug: g.slug,
        name: g.name,
        specialty: g.specialty,
        description: g.description,
        isActive: true,
      },
      update: {},
    });
  }
}

export const networkFeedGroupService = {
  async listFeed(userId: string, query: unknown) {
    const me = await getActorProfile(userId, false);
    const { scope, groupId, page, limit } = feedQuerySchema.parse(query);
    const blockedUserIds = Array.from(await getBlockedUserIdSet(userId));

    let allowedAuthorProfileIds: string[] | undefined;
    if (!groupId && scope === "CONNECTIONS") {
      const connections = await prisma.professionalConnection.findMany({
        where: {
          status: "ACCEPTED",
          OR: [{ requesterId: me.id }, { recipientId: me.id }],
        },
        select: { requesterId: true, recipientId: true },
      });
      allowedAuthorProfileIds = [
        me.id,
        ...connections.map((c) =>
          c.requesterId === me.id ? c.recipientId : c.requesterId
        ),
      ];
    }

    const where: Prisma.NetworkPostWhereInput = {
      status: "PUBLISHED",
      ...(groupId ? { groupId } : { groupId: null }),
      ...(allowedAuthorProfileIds
        ? { authorProfileId: { in: allowedAuthorProfileIds } }
        : {}),
      author: {
        OR: [{ id: me.id }, { visibleToEmployers: true }],
        user: {
          status: "ACTIVE",
          ...(blockedUserIds.length > 0
            ? { id: { notIn: blockedUserIds } }
            : {}),
        },
      },
    };

    const [rows, total] = await Promise.all([
      prisma.networkPost.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          author: {
            select: {
              id: true,
              userId: true,
              profileImage: true,
              designation: true,
              specialty: true,
              verificationStatus: true,
              user: { select: { fullName: true } },
            },
          },
          group: { select: { id: true, name: true, slug: true, specialty: true } },
          sharedFrom: {
            select: {
              id: true,
              content: true,
              imageUrl: true,
              status: true,
              createdAt: true,
              author: {
                select: {
                  id: true,
                  designation: true,
                  verificationStatus: true,
                  user: { select: { fullName: true } },
                },
              },
            },
          },
          likes: {
            where: { jobSeekerId: me.id },
            select: { id: true },
          },
          comments: {
            where: {
              status: "PUBLISHED",
              author: {
                user: {
                  status: "ACTIVE",
                  ...(blockedUserIds.length > 0
                    ? { id: { notIn: blockedUserIds } }
                    : {}),
                },
              },
            },
            orderBy: { createdAt: "asc" },
            take: 3,
            include: {
              author: {
                select: {
                  id: true,
                  profileImage: true,
                  designation: true,
                  verificationStatus: true,
                  user: { select: { fullName: true } },
                },
              },
            },
          },
          _count: {
            select: {
              likes: true,
              comments: { where: { status: "PUBLISHED" } },
              shares: { where: { status: "PUBLISHED" } },
            },
          },
        },
      }),
      prisma.networkPost.count({ where }),
    ]);

    return {
      items: rows.map((p) => ({
        id: p.id,
        content: p.content,
        imageUrl: p.imageUrl ?? undefined,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
        isOwnPost: p.authorProfileId === me.id,
        isLikedByMe: p.likes.length > 0,
        likeCount: p._count.likes,
        commentCount: p._count.comments,
        shareCount: p._count.shares,
        group: p.group ?? undefined,
        author: {
          id: p.author.id,
          userId: p.author.userId,
          fullName: p.author.user.fullName,
          profileImage: p.author.profileImage ?? undefined,
          designation: p.author.designation ?? "Healthcare Professional",
          specialty: p.author.specialty ?? "Healthcare",
          isVerified: p.author.verificationStatus === "VERIFIED",
        },
        sharedFrom:
          p.sharedFrom && p.sharedFrom.status === "PUBLISHED"
            ? {
                id: p.sharedFrom.id,
                content: p.sharedFrom.content,
                imageUrl: p.sharedFrom.imageUrl ?? undefined,
                createdAt: p.sharedFrom.createdAt.toISOString(),
                authorName: p.sharedFrom.author.user.fullName,
                authorDesignation:
                  p.sharedFrom.author.designation ?? "Healthcare Professional",
                authorVerified:
                  p.sharedFrom.author.verificationStatus === "VERIFIED",
              }
            : undefined,
        commentsPreview: p.comments.map((c) => ({
          id: c.id,
          content: c.content,
          createdAt: c.createdAt.toISOString(),
          isOwnComment: c.authorProfileId === me.id,
          author: {
            id: c.author.id,
            fullName: c.author.user.fullName,
            profileImage: c.author.profileImage ?? undefined,
            designation: c.author.designation ?? "Healthcare Professional",
            isVerified: c.author.verificationStatus === "VERIFIED",
          },
        })),
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      feedPolicy: scope,
    };
  },

  async createPost(
    userId: string,
    body: unknown,
    file?: Express.Multer.File
  ) {
    const me = await getActorProfile(userId, true);
    const payload = createPostSchema.parse(body);

    if (payload.groupId) {
      const membership = await prisma.networkGroupMember.findFirst({
        where: {
          groupId: payload.groupId,
          jobSeekerId: me.id,
          group: { isActive: true },
        },
        include: { group: { select: { name: true } } },
      });
      if (!membership) {
        throw new AppError(
          "You must join this active specialty group before creating a post.",
          403
        );
      }
    }

    let imageUrl: string | null = null;
    if (file?.buffer?.length) {
      imageUrl = await optimizeAndUploadImage({
        buffer: file.buffer,
        publicId: `d5-connect/network-posts/${me.id}/${randomUUID()}`,
        width: 1200,
        height: 900,
      });
    }

    return prisma.$transaction(async (tx) => {
      const created = await tx.networkPost.create({
        data: {
          authorProfileId: me.id,
          groupId: payload.groupId || null,
          content: payload.content,
          imageUrl,
          status: "PUBLISHED",
        },
      });

      // Notify up to 10 connected/recent peers inside a group cleanly when posting in a group
      if (payload.groupId) {
        const groupMembers = await tx.networkGroupMember.findMany({
          where: {
            groupId: payload.groupId,
            jobSeekerId: { not: me.id },
          },
          orderBy: { joinedAt: "desc" },
          take: 10,
          select: { jobSeeker: { select: { userId: true } } },
        });
        for (const m of groupMembers) {
          await notifyUnique(tx, {
            userId: m.jobSeeker.userId,
            title: "New Specialty Group Post",
            message: `${me.user.fullName} shared a new post in your specialty group.`,
            link: `/job-seeker/network?tab=GROUPS&groupId=${payload.groupId}`,
            entityType: "NetworkGroup",
            entityId: payload.groupId,
          });
        }
      }

      return {
        id: created.id,
        content: created.content,
        imageUrl: created.imageUrl ?? undefined,
        groupId: created.groupId ?? undefined,
        createdAt: created.createdAt.toISOString(),
      };
    });
  },

  async updatePost(userId: string, postId: string, body: unknown) {
    const me = await getActorProfile(userId, true);
    const payload = updatePostSchema.parse(body);

    const existing = await prisma.networkPost.findFirst({
      where: {
        id: postId,
        authorProfileId: me.id,
        status: "PUBLISHED",
      },
    });
    if (!existing) {
      throw new AppError("Post not found or not editable", 404);
    }

    const updated = await prisma.networkPost.update({
      where: { id: existing.id },
      data: { content: payload.content },
    });

    return {
      id: updated.id,
      content: updated.content,
      updatedAt: updated.updatedAt.toISOString(),
    };
  },

  async deletePost(userId: string, postId: string) {
    const me = await getActorProfile(userId, false);
    const existing = await prisma.networkPost.findFirst({
      where: { id: postId, authorProfileId: me.id },
      select: { id: true },
    });
    if (!existing) {
      throw new AppError("Post not found", 404);
    }
    await prisma.networkPost.delete({ where: { id: existing.id } });
  },

  async toggleLike(userId: string, postId: string) {
    const me = await getActorProfile(userId, true);
    const blocked = await getBlockedUserIdSet(userId);

    const post = await prisma.networkPost.findFirst({
      where: { id: postId, status: "PUBLISHED" },
      include: { author: { select: { userId: true } } },
    });
    if (!post || blocked.has(post.author.userId)) {
      throw new AppError("Post not found", 404);
    }

    return prisma.$transaction(async (tx) => {
      const existing = await tx.networkPostLike.findUnique({
        where: {
          postId_jobSeekerId: { postId: post.id, jobSeekerId: me.id },
        },
      });

      let liked = false;
      if (existing) {
        await tx.networkPostLike.delete({ where: { id: existing.id } });
      } else {
        await tx.networkPostLike.create({
          data: { postId: post.id, jobSeekerId: me.id },
        });
        liked = true;

        if (post.author.userId !== userId) {
          await notifyUnique(tx, {
            userId: post.author.userId,
            title: "Post Liked",
            message: `${me.user.fullName} liked your post.`,
            link: "/job-seeker/network",
            entityType: "NetworkPost",
            entityId: post.id,
          });
        }
      }

      const likeCount = await tx.networkPostLike.count({
        where: { postId: post.id },
      });
      return { liked, likeCount };
    });
  },

  async listComments(userId: string, postId: string) {
    const me = await getActorProfile(userId, false);
    const blocked = Array.from(await getBlockedUserIdSet(userId));

    const post = await prisma.networkPost.findFirst({
      where: { id: postId, status: "PUBLISHED" },
      select: { id: true, author: { select: { userId: true } } },
    });
    if (!post || blocked.includes(post.author.userId)) {
      throw new AppError("Post not found", 404);
    }

    const rows = await prisma.networkPostComment.findMany({
      where: {
        postId: post.id,
        status: "PUBLISHED",
        author: {
          user: {
            status: "ACTIVE",
            ...(blocked.length > 0 ? { id: { notIn: blocked } } : {}),
          },
        },
      },
      orderBy: { createdAt: "asc" },
      take: 50,
      include: {
        author: {
          select: {
            id: true,
            profileImage: true,
            designation: true,
            verificationStatus: true,
            user: { select: { fullName: true } },
          },
        },
      },
    });

    return rows.map((c) => ({
      id: c.id,
      content: c.content,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
      isOwnComment: c.authorProfileId === me.id,
      author: {
        id: c.author.id,
        fullName: c.author.user.fullName,
        profileImage: c.author.profileImage ?? undefined,
        designation: c.author.designation ?? "Healthcare Professional",
        isVerified: c.author.verificationStatus === "VERIFIED",
      },
    }));
  },

  async createComment(userId: string, postId: string, body: unknown) {
    const me = await getActorProfile(userId, true);
    const payload = commentSchema.parse(body);
    const blocked = await getBlockedUserIdSet(userId);

    const post = await prisma.networkPost.findFirst({
      where: { id: postId, status: "PUBLISHED" },
      include: { author: { select: { userId: true } } },
    });
    if (!post || blocked.has(post.author.userId)) {
      throw new AppError("Post not found", 404);
    }

    return prisma.$transaction(async (tx) => {
      const created = await tx.networkPostComment.create({
        data: {
          postId: post.id,
          authorProfileId: me.id,
          content: payload.content,
          status: "PUBLISHED",
        },
      });

      if (post.author.userId !== userId) {
        await notifyUnique(tx, {
          userId: post.author.userId,
          title: "New Comment on Your Post",
          message: `${me.user.fullName} commented on your post.`,
          link: "/job-seeker/network",
          entityType: "NetworkPost",
          entityId: post.id,
        });
      }

      return {
        id: created.id,
        content: created.content,
        createdAt: created.createdAt.toISOString(),
        isOwnComment: true,
        author: {
          id: me.id,
          fullName: me.user.fullName,
          profileImage: me.profileImage ?? undefined,
          designation: me.designation ?? "Healthcare Professional",
          isVerified: true,
        },
      };
    });
  },

  async updateComment(userId: string, commentId: string, body: unknown) {
    const me = await getActorProfile(userId, true);
    const payload = commentSchema.parse(body);

    const existing = await prisma.networkPostComment.findFirst({
      where: {
        id: commentId,
        authorProfileId: me.id,
        status: "PUBLISHED",
      },
    });
    if (!existing) {
      throw new AppError("Comment not found or not editable", 404);
    }

    const updated = await prisma.networkPostComment.update({
      where: { id: existing.id },
      data: { content: payload.content },
    });
    return {
      id: updated.id,
      content: updated.content,
      updatedAt: updated.updatedAt.toISOString(),
    };
  },

  async deleteComment(userId: string, commentId: string) {
    const me = await getActorProfile(userId, false);
    const existing = await prisma.networkPostComment.findFirst({
      where: { id: commentId, authorProfileId: me.id },
      select: { id: true },
    });
    if (!existing) {
      throw new AppError("Comment not found", 404);
    }
    await prisma.networkPostComment.delete({ where: { id: existing.id } });
  },

  async sharePost(userId: string, postId: string, body: unknown) {
    const me = await getActorProfile(userId, true);
    const payload = sharePostSchema.parse(body ?? {});
    const blocked = await getBlockedUserIdSet(userId);

    const original = await prisma.networkPost.findFirst({
      where: { id: postId, status: "PUBLISHED" },
      include: { author: { select: { userId: true } } },
    });
    if (!original || blocked.has(original.author.userId)) {
      throw new AppError("Post not found or unavailable to share", 404);
    }

    if (payload.groupId) {
      const member = await prisma.networkGroupMember.findFirst({
        where: {
          groupId: payload.groupId,
          jobSeekerId: me.id,
          group: { isActive: true },
        },
      });
      if (!member) {
        throw new AppError("Join the target group before sharing into it.", 403);
      }
    }

    return prisma.$transaction(async (tx) => {
      const shared = await tx.networkPost.create({
        data: {
          authorProfileId: me.id,
          groupId: payload.groupId || null,
          sharedFromPostId: original.sharedFromPostId || original.id,
          content: payload.content?.trim() || "Shared a post with my network.",
          status: "PUBLISHED",
        },
      });

      if (original.author.userId !== userId) {
        await notifyUnique(tx, {
          userId: original.author.userId,
          title: "Your Post Was Shared",
          message: `${me.user.fullName} shared your post in the network.`,
          link: "/job-seeker/network",
          entityType: "NetworkPost",
          entityId: original.id,
        });
      }

      return {
        id: shared.id,
        sharedFromPostId: shared.sharedFromPostId,
        content: shared.content,
        createdAt: shared.createdAt.toISOString(),
      };
    });
  },

  // Groups
  async listGroups(userId: string, query: unknown) {
    const me = await getActorProfile(userId, false);
    const { search, specialty } = groupQuerySchema.parse(query);
    await ensureDefaultGroupsIfEmpty();

    const where: Prisma.NetworkGroupWhereInput = {
      isActive: true,
      ...(specialty ? { specialty: { contains: specialty } } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search } },
              { specialty: { contains: search } },
              { description: { contains: search } },
            ],
          }
        : {}),
    };

    const rows = await prisma.networkGroup.findMany({
      where,
      orderBy: [{ name: "asc" }],
      include: {
        memberships: {
          where: { jobSeekerId: me.id },
          select: { id: true },
        },
        _count: {
          select: {
            memberships: true,
            posts: { where: { status: "PUBLISHED" } },
          },
        },
      },
    });

    return rows.map((g) => ({
      id: g.id,
      slug: g.slug,
      name: g.name,
      specialty: g.specialty,
      description: g.description,
      isActive: g.isActive,
      isJoined: g.memberships.length > 0,
      memberCount: g._count.memberships,
      postCount: g._count.posts,
    }));
  },

  async getGroupDetails(userId: string, groupId: string) {
    const me = await getActorProfile(userId, false);
    const blocked = Array.from(await getBlockedUserIdSet(userId));

    const group = await prisma.networkGroup.findFirst({
      where: { id: groupId, isActive: true },
      include: {
        memberships: {
          where: {
            jobSeeker: {
              user: {
                status: "ACTIVE",
                ...(blocked.length > 0 ? { id: { notIn: blocked } } : {}),
              },
            },
          },
          orderBy: { joinedAt: "desc" },
          take: 30,
          include: {
            jobSeeker: {
              select: {
                id: true,
                profileImage: true,
                designation: true,
                specialty: true,
                verificationStatus: true,
                user: { select: { fullName: true } },
              },
            },
          },
        },
        _count: {
          select: {
            memberships: true,
            posts: { where: { status: "PUBLISHED" } },
          },
        },
      },
    });
    if (!group) {
      throw new AppError("Specialty group not found", 404);
    }

    const isJoined = group.memberships.some((m) => m.jobSeekerId === me.id);

    return {
      id: group.id,
      slug: group.slug,
      name: group.name,
      specialty: group.specialty,
      description: group.description,
      isActive: group.isActive,
      isJoined,
      memberCount: group._count.memberships,
      postCount: group._count.posts,
      members: group.memberships.map((m) => ({
        id: m.jobSeeker.id,
        fullName: m.jobSeeker.user.fullName,
        profileImage: m.jobSeeker.profileImage ?? undefined,
        designation: m.jobSeeker.designation ?? "Healthcare Professional",
        specialty: m.jobSeeker.specialty ?? "",
        isVerified: m.jobSeeker.verificationStatus === "VERIFIED",
        joinedAt: m.joinedAt.toISOString(),
      })),
    };
  },

  async joinGroup(userId: string, groupId: string) {
    const me = await getActorProfile(userId, false);
    const group = await prisma.networkGroup.findFirst({
      where: { id: groupId, isActive: true },
      select: { id: true, name: true },
    });
    if (!group) {
      throw new AppError("Specialty group not found or inactive", 404);
    }

    await prisma.networkGroupMember.upsert({
      where: {
        groupId_jobSeekerId: { groupId: group.id, jobSeekerId: me.id },
      },
      create: { groupId: group.id, jobSeekerId: me.id },
      update: {},
    });

    return { groupId: group.id, joined: true };
  },

  async leaveGroup(userId: string, groupId: string) {
    const me = await getActorProfile(userId, false);
    await prisma.networkGroupMember.deleteMany({
      where: { groupId, jobSeekerId: me.id },
    });
    return { groupId, joined: false };
  },

  // Content Reports
  async reportContent(userId: string, body: unknown) {
    await getActorProfile(userId, false);
    const payload = reportContentSchema.parse(body);

    if (payload.targetType === "POST") {
      const post = await prisma.networkPost.findFirst({
        where: { id: payload.targetId, status: "PUBLISHED" },
        select: { id: true },
      });
      if (!post) throw new AppError("Post not found", 404);
    } else {
      const comment = await prisma.networkPostComment.findFirst({
        where: { id: payload.targetId, status: "PUBLISHED" },
        select: { id: true },
      });
      if (!comment) throw new AppError("Comment not found", 404);
    }

    try {
      return await prisma.networkContentReport.create({
        data: {
          targetType: payload.targetType,
          postId: payload.targetType === "POST" ? payload.targetId : null,
          commentId: payload.targetType === "COMMENT" ? payload.targetId : null,
          reporterUserId: userId,
          reason: payload.reason as UserReportReason,
          description: payload.description || null,
          status: "OPEN",
        },
        select: {
          id: true,
          targetType: true,
          status: true,
          reason: true,
          createdAt: true,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new AppError("You have already reported this content.", 409);
      }
      throw error;
    }
  },

  // Admin Group Management & Content Moderation
  async listAdminGroups() {
    await ensureDefaultGroupsIfEmpty();
    const groups = await prisma.networkGroup.findMany({
      orderBy: [{ name: "asc" }],
      include: {
        _count: {
          select: { memberships: true, posts: true },
        },
      },
    });
    return groups.map((g) => ({
      id: g.id,
      slug: g.slug,
      name: g.name,
      specialty: g.specialty,
      description: g.description,
      isActive: g.isActive,
      memberCount: g._count.memberships,
      postCount: g._count.posts,
      createdAt: g.createdAt.toISOString(),
    }));
  },

  async createAdminGroup(adminUserId: string, body: unknown) {
    const payload = adminGroupCreateSchema.parse(body);
    try {
      const created = await prisma.networkGroup.create({
        data: {
          ...payload,
          createdByAdminId: adminUserId,
        },
      });
      await recordAuditLog(prisma, {
        actorUserId: adminUserId,
        action: "NETWORK_GROUP_CREATED",
        entityType: "NetworkGroup",
        entityId: created.id,
        metadata: { slug: created.slug, specialty: created.specialty },
      });
      return created;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new AppError("A group with this slug already exists", 409);
      }
      throw error;
    }
  },

  async updateAdminGroup(adminUserId: string, groupId: string, body: unknown) {
    const payload = adminGroupUpdateSchema.parse(body);
    const updated = await prisma.networkGroup.update({
      where: { id: groupId },
      data: payload,
    });
    await recordAuditLog(prisma, {
      actorUserId: adminUserId,
      action: "NETWORK_GROUP_UPDATED",
      entityType: "NetworkGroup",
      entityId: updated.id,
      metadata: { isActive: updated.isActive, name: updated.name },
    });
    return updated;
  },

  async listAdminNetworkReports(query: {
    status?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Number(query.page) || 1;
    const limit = Math.min(Number(query.limit) || 20, 50);
    const where: Prisma.NetworkContentReportWhereInput = query.status
      ? { status: query.status as NetworkReportStatus }
      : {};

    const [items, total] = await Promise.all([
      prisma.networkContentReport.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          post: {
            select: {
              id: true,
              content: true,
              status: true,
              author: { select: { user: { select: { fullName: true } } } },
            },
          },
          comment: {
            select: {
              id: true,
              content: true,
              status: true,
              postId: true,
              author: { select: { user: { select: { fullName: true } } } },
            },
          },
        },
      }),
      prisma.networkContentReport.count({ where }),
    ]);

    return {
      items: items.map((r) => ({
        id: r.id,
        targetType: r.targetType,
        postId: r.postId ?? undefined,
        commentId: r.commentId ?? undefined,
        reason: r.reason,
        description: r.description ?? "",
        status: r.status,
        adminNotes: r.adminNotes ?? undefined,
        contentPreview: r.post?.content ?? r.comment?.content ?? "",
        contentStatus: r.post?.status ?? r.comment?.status ?? "REMOVED",
        authorName:
          r.post?.author.user.fullName ??
          r.comment?.author.user.fullName ??
          "Professional",
        createdAt: r.createdAt.toISOString(),
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async moderatePostByAdmin(
    adminUserId: string,
    postId: string,
    body: unknown
  ) {
    const payload = moderateContentSchema.parse(body);
    if (payload.status !== "PUBLISHED" && !payload.moderationReason?.trim()) {
      throw new AppError("Moderation reason is required", 400);
    }

    return prisma.$transaction(async (tx) => {
      const post = await tx.networkPost.findUnique({ where: { id: postId } });
      if (!post) throw new AppError("Post not found", 404);

      const updated = await tx.networkPost.update({
        where: { id: postId },
        data: {
          status: payload.status as NetworkContentStatus,
          moderationReason: payload.moderationReason?.trim() || null,
          moderatedByAdminId: adminUserId,
          moderatedAt: new Date(),
        },
      });

      if (payload.status !== "PUBLISHED") {
        await tx.networkContentReport.updateMany({
          where: { postId, status: "OPEN" },
          data: {
            status: "ACTION_TAKEN",
            reviewedByAdminId: adminUserId,
            reviewedAt: new Date(),
            adminNotes: payload.moderationReason?.trim() || "Post moderated",
          },
        });
      }

      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: `NETWORK_POST_${payload.status}`,
        entityType: "NetworkPost",
        entityId: postId,
        metadata: {
          status: payload.status,
          reason: payload.moderationReason || null,
        },
      });

      return updated;
    });
  },

  async moderateCommentByAdmin(
    adminUserId: string,
    commentId: string,
    body: unknown
  ) {
    const payload = moderateContentSchema.parse(body);
    if (payload.status !== "PUBLISHED" && !payload.moderationReason?.trim()) {
      throw new AppError("Moderation reason is required", 400);
    }

    return prisma.$transaction(async (tx) => {
      const comment = await tx.networkPostComment.findUnique({
        where: { id: commentId },
      });
      if (!comment) throw new AppError("Comment not found", 404);

      const updated = await tx.networkPostComment.update({
        where: { id: commentId },
        data: {
          status: payload.status as NetworkContentStatus,
          moderationReason: payload.moderationReason?.trim() || null,
          moderatedByAdminId: adminUserId,
          moderatedAt: new Date(),
        },
      });

      if (payload.status !== "PUBLISHED") {
        await tx.networkContentReport.updateMany({
          where: { commentId, status: "OPEN" },
          data: {
            status: "ACTION_TAKEN",
            reviewedByAdminId: adminUserId,
            reviewedAt: new Date(),
            adminNotes: payload.moderationReason?.trim() || "Comment moderated",
          },
        });
      }

      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: `NETWORK_COMMENT_${payload.status}`,
        entityType: "NetworkPostComment",
        entityId: commentId,
        metadata: {
          status: payload.status,
          reason: payload.moderationReason || null,
        },
      });

      return updated;
    });
  },

  async resolveReportByAdmin(
    adminUserId: string,
    reportId: string,
    body: unknown
  ) {
    const payload = resolveReportSchema.parse(body);

    return prisma.$transaction(async (tx) => {
      const report = await tx.networkContentReport.findUnique({
        where: { id: reportId },
      });
      if (!report) throw new AppError("Network report not found", 404);

      const updated = await tx.networkContentReport.update({
        where: { id: reportId },
        data: {
          status: payload.status as NetworkReportStatus,
          adminNotes: payload.adminNotes ?? report.adminNotes,
          reviewedByAdminId: adminUserId,
          reviewedAt: new Date(),
        },
      });

      if (payload.contentStatus && payload.contentStatus !== "PUBLISHED") {
        if (report.postId) {
          await tx.networkPost.update({
            where: { id: report.postId },
            data: {
              status: payload.contentStatus as NetworkContentStatus,
              moderationReason: payload.adminNotes || "Moderated from network report",
              moderatedByAdminId: adminUserId,
              moderatedAt: new Date(),
            },
          });
        } else if (report.commentId) {
          await tx.networkPostComment.update({
            where: { id: report.commentId },
            data: {
              status: payload.contentStatus as NetworkContentStatus,
              moderationReason: payload.adminNotes || "Moderated from network report",
              moderatedByAdminId: adminUserId,
              moderatedAt: new Date(),
            },
          });
        }
      }

      await recordAuditLog(tx, {
        actorUserId: adminUserId,
        action: `NETWORK_REPORT_${payload.status}`,
        entityType: "NetworkContentReport",
        entityId: reportId,
        metadata: {
          targetType: report.targetType,
          contentStatus: payload.contentStatus ?? null,
        },
      });

      return updated;
    });
  },
};

