import path from "node:path";
import { z } from "zod";
import { prisma } from "../config/database";
import { Prisma } from "../generated/prisma/client";
import { AppError } from "../utils/AppError";
import { entitlementService } from "./entitlement.service";
import { createNotification } from "./notification.service";
import { recordAuditLog } from "./audit.service";
import { savePrivateFile } from "../utils/storage";
import {
  emitToUser,
  isUserOnline,
} from "../realtime/emitter";

const conversationQuerySchema = z.object({
  search: z.string().trim().optional(),
  filter: z
    .enum(["ALL", "UNREAD", "EMPLOYER", "PROFESSIONAL"])
    .default("ALL"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const createConversationSchema = z.object({
  participantId: z.string().uuid("Valid participant ID is required"),
  type: z.enum(["EMPLOYER", "PROFESSIONAL"]).optional(),
});

const sendMessageSchema = z.object({
  content: z
    .string()
    .trim()
    .max(2000, "Message must not exceed 2000 characters")
    .optional()
    .default(""),
  clientMessageId: z.string().trim().min(1).max(64).optional(),
});

function validateChatAttachmentBuffer(
  buffer: Buffer,
  mimetype: string,
  originalName: string
): string {
  if (!buffer || buffer.length === 0) {
    throw new AppError("Uploaded attachment file is empty.", 400);
  }
  const ext = path.extname(originalName).replace(".", "").toLowerCase();
  if (mimetype === "application/pdf" && ext === "pdf") {
    if (buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
      throw new AppError("Invalid PDF attachment file.", 400);
    }
    return "pdf";
  }
  if (mimetype === "image/jpeg" && (ext === "jpg" || ext === "jpeg")) {
    if (!(buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff)) {
      throw new AppError("Invalid JPEG attachment image.", 400);
    }
    return ext;
  }
  if (mimetype === "image/png" && ext === "png") {
    if (
      !(
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47
      )
    ) {
      throw new AppError("Invalid PNG attachment image.", 400);
    }
    return "png";
  }
  if (mimetype === "image/webp" && ext === "webp") {
    if (
      buffer.subarray(0, 4).toString("ascii") !== "RIFF" ||
      buffer.subarray(8, 12).toString("ascii") !== "WEBP"
    ) {
      throw new AppError("Invalid WEBP attachment image.", 400);
    }
    return "webp";
  }
  if (
    mimetype ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" &&
    ext === "docx"
  ) {
    if (!(buffer[0] === 0x50 && buffer[1] === 0x4b)) {
      throw new AppError("Invalid DOCX document attachment.", 400);
    }
    return "docx";
  }
  if (mimetype === "application/msword" && ext === "doc") {
    if (
      !(
        buffer[0] === 0xd0 &&
        buffer[1] === 0xcf &&
        buffer[2] === 0x11 &&
        buffer[3] === 0xe0
      )
    ) {
      throw new AppError("Invalid DOC document attachment.", 400);
    }
    return "doc";
  }
  throw new AppError("Unsupported attachment file type.", 400);
}

function formatMessageRecord(
  msg: {
    id: string;
    conversationId: string;
    senderUserId: string;
    content: string;
    attachmentName?: string | null;
    attachmentMimeType?: string | null;
    attachmentSizeBytes?: number | null;
    createdAt: Date;
  },
  viewerUserId: string,
  peerLastReadAt?: Date | null,
  viewerLastReadAt?: Date | null
) {
  return {
    id: msg.id,
    conversationId: msg.conversationId,
    sender: (msg.senderUserId === viewerUserId
      ? "SELF"
      : "OTHER") as "SELF" | "OTHER",
    content: msg.content,
    ...(msg.attachmentName && msg.attachmentMimeType
      ? {
          attachment: {
            fileName: msg.attachmentName,
            mimeType: msg.attachmentMimeType,
            sizeBytes: msg.attachmentSizeBytes ?? 0,
            isImage: msg.attachmentMimeType.startsWith("image/"),
          },
        }
      : {}),
    createdAt: msg.createdAt.toISOString(),
    readAt:
      msg.senderUserId === viewerUserId
        ? peerLastReadAt && peerLastReadAt >= msg.createdAt
          ? peerLastReadAt.toISOString()
          : undefined
        : viewerLastReadAt && viewerLastReadAt >= msg.createdAt
          ? viewerLastReadAt.toISOString()
          : undefined,
  };
}

const messagesQuerySchema = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

const shortlistedQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
});

const reportUserSchema = z.object({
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

async function getBlockStatusMap(userId: string, otherUserIds: string[]) {
  const map = new Map<
    string,
    { isBlockedByMe: boolean; hasBlockedMe: boolean }
  >();
  if (otherUserIds.length === 0) return map;

  const blocks = await prisma.userBlock.findMany({
    where: {
      OR: [
        { blockerUserId: userId, blockedUserId: { in: otherUserIds } },
        { blockerUserId: { in: otherUserIds }, blockedUserId: userId },
      ],
    },
    select: { blockerUserId: true, blockedUserId: true },
  });

  for (const b of blocks) {
    const otherId =
      b.blockerUserId === userId ? b.blockedUserId : b.blockerUserId;
    const prev = map.get(otherId) ?? {
      isBlockedByMe: false,
      hasBlockedMe: false,
    };
    if (b.blockerUserId === userId) prev.isBlockedByMe = true;
    if (b.blockedUserId === userId) prev.hasBlockedMe = true;
    map.set(otherId, prev);
  }
  return map;
}

function getInitials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p.charAt(0).toUpperCase())
      .join("") || "U"
  );
}

async function resolveTargetUser(
  participantId: string,
  type?: "EMPLOYER" | "PROFESSIONAL"
) {
  const userSelect = {
    id: true,
    role: true,
    status: true,
    jobSeekerProfile: {
      select: { id: true, visibleToEmployers: true },
    },
    employerProfile: {
      select: { id: true, verificationStatus: true },
    },
  } as const;

  const directUser = await prisma.user.findFirst({
    where: { id: participantId, status: "ACTIVE" },
    select: userSelect,
  });
  if (directUser) return directUser;

  if (type === "EMPLOYER" || !type) {
    const employer = await prisma.employerProfile.findUnique({
      where: { id: participantId },
      select: { user: { select: userSelect } },
    });
    if (employer?.user && employer.user.status === "ACTIVE") {
      return employer.user;
    }
  }

  if (type === "PROFESSIONAL" || !type) {
    const seeker = await prisma.jobSeekerProfile.findUnique({
      where: { id: participantId },
      select: { user: { select: userSelect } },
    });
    if (seeker?.user && seeker.user.status === "ACTIVE") {
      return seeker.user;
    }
  }

  throw new AppError("Recipient not found", 404);
}

async function hasJobSeekerEmployerRelationship(
  jobSeekerProfileId: string,
  employerProfileId: string
): Promise<boolean> {
  const [app, inv] = await Promise.all([
    prisma.jobApplication.findFirst({
      where: {
        jobSeekerId: jobSeekerProfileId,
        job: { employerId: employerProfileId },
      },
      select: { id: true },
    }),
    prisma.jobInvitation.findFirst({
      where: {
        jobSeekerId: jobSeekerProfileId,
        employerId: employerProfileId,
      },
      select: { id: true },
    }),
  ]);
  return Boolean(app || inv);
}

function formatParticipant(
  otherUser: {
    id: string;
    fullName: string;
    role: string;
    isVerified: boolean;
    lastActiveAt?: Date | null;
    jobSeekerProfile: {
      id: string;
      designation: string | null;
      profileImage: string | null;
      verificationStatus: string;
    } | null;
    employerProfile: {
      id: string;
      organizationName: string;
      designation: string | null;
      logo: string | null;
      verificationStatus: string;
    } | null;
  }
) {
  const online = isUserOnline(otherUser.id);
  const lastSeenAt = otherUser.lastActiveAt
    ? otherUser.lastActiveAt.toISOString()
    : undefined;

  if (otherUser.role === "EMPLOYER" && otherUser.employerProfile) {
    return {
      id: otherUser.employerProfile.id,
      userId: otherUser.id,
      name: otherUser.employerProfile.organizationName,
      initials: getInitials(otherUser.employerProfile.organizationName),
      designation:
        otherUser.employerProfile.designation || "Hiring Team",
      organization: otherUser.employerProfile.organizationName,
      profileImage: otherUser.employerProfile.logo ?? undefined,
      type: "EMPLOYER" as const,
      isVerified:
        otherUser.employerProfile.verificationStatus === "VERIFIED",
      isOnline: online,
      lastSeenAt,
    };
  }

  return {
    id: otherUser.jobSeekerProfile?.id ?? otherUser.id,
    userId: otherUser.id,
    name: otherUser.fullName,
    initials: getInitials(otherUser.fullName),
    designation:
      otherUser.jobSeekerProfile?.designation || "Healthcare Professional",
    organization: undefined,
    profileImage: otherUser.jobSeekerProfile?.profileImage ?? undefined,
    type: "PROFESSIONAL" as const,
    isVerified:
      otherUser.jobSeekerProfile?.verificationStatus === "VERIFIED" ||
      otherUser.isVerified,
    isOnline: online,
    lastSeenAt,
  };
}

export const messageService = {
  async listConversations(userId: string, query: unknown) {
    const { search, filter, page, limit } =
      conversationQuerySchema.parse(query);

    const memberships = await prisma.conversationParticipant.findMany({
      where: { userId },
      include: {
        conversation: {
          include: {
            participants: {
              include: {
                user: {
                  select: {
                    id: true,
                    fullName: true,
                    role: true,
                    isVerified: true,
                    lastActiveAt: true,
                    jobSeekerProfile: {
                      select: {
                        id: true,
                        designation: true,
                        profileImage: true,
                        verificationStatus: true,
                      },
                    },
                    employerProfile: {
                      select: {
                        id: true,
                        organizationName: true,
                        designation: true,
                        logo: true,
                        verificationStatus: true,
                      },
                    },
                  },
                },
              },
            },
            messages: {
              orderBy: { createdAt: "desc" },
              take: 25,
            },
          },
        },
      },
      orderBy: {
        conversation: { lastMessageAt: "desc" },
      },
    });

    const otherUserIds = memberships
      .map(
        (m) =>
          m.conversation.participants.find((p) => p.userId !== userId)?.userId
      )
      .filter((id): id is string => Boolean(id));
    const blockMap = await getBlockStatusMap(userId, otherUserIds);

    const formatted = memberships
      .map((m) => {
        const otherMember = m.conversation.participants.find(
          (p) => p.userId !== userId
        );
        if (!otherMember) return null;

        const blockFlags = blockMap.get(otherMember.userId) ?? {
          isBlockedByMe: false,
          hasBlockedMe: false,
        };
        const participant = formatParticipant(otherMember.user);
        const unreadCount = m.conversation.messages.filter(
          (msg) =>
            msg.senderUserId !== userId &&
            (!m.lastReadAt || msg.createdAt > m.lastReadAt)
        ).length;

        const orderedMessages = [...m.conversation.messages]
          .reverse()
          .map((msg) =>
            formatMessageRecord(
              msg,
              userId,
              otherMember.lastReadAt,
              m.lastReadAt
            )
          );

        return {
          id: m.conversation.id,
          participant,
          messages: orderedMessages,
          unreadCount,
          isBlockedByMe: blockFlags.isBlockedByMe,
          hasBlockedMe: blockFlags.hasBlockedMe,
          createdAt: m.conversation.createdAt.toISOString(),
          updatedAt: m.conversation.lastMessageAt.toISOString(),
        };
      })
      .filter((c): c is NonNullable<typeof c> => c !== null)
      .filter((c) => {
        if (filter === "UNREAD" && c.unreadCount === 0) return false;
        if (filter === "EMPLOYER" && c.participant.type !== "EMPLOYER")
          return false;
        if (
          filter === "PROFESSIONAL" &&
          c.participant.type !== "PROFESSIONAL"
        )
          return false;

        if (search) {
          const term = search.toLowerCase();
          const hit =
            c.participant.name.toLowerCase().includes(term) ||
            c.participant.designation.toLowerCase().includes(term) ||
            c.messages.some((m) =>
              m.content.toLowerCase().includes(term)
            );
          if (!hit) return false;
        }
        return true;
      });

    const total = formatted.length;
    const items = formatted.slice((page - 1) * limit, page * limit);

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async getSummary(userId: string) {
    const memberships = await prisma.conversationParticipant.findMany({
      where: { userId },
      select: { conversationId: true, lastReadAt: true },
    });

    let unreadConversations = 0;
    let unreadMessages = 0;

    for (const m of memberships) {
      const count = await prisma.message.count({
        where: {
          conversationId: m.conversationId,
          senderUserId: { not: userId },
          ...(m.lastReadAt ? { createdAt: { gt: m.lastReadAt } } : {}),
        },
      });
      if (count > 0) {
        unreadConversations++;
        unreadMessages += count;
      }
    }

    return {
      totalConversations: memberships.length,
      unreadConversations,
      unreadMessages,
    };
  },

  async checkEmployerMessagingEligibility(userId: string, employerId: string) {
    const [seekerUser, targetEmployer, entitlements] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          status: true,
          role: true,
          jobSeekerProfile: { select: { id: true } },
        },
      }),
      prisma.employerProfile.findUnique({
        where: { id: employerId },
        select: {
          id: true,
          userId: true,
          user: { select: { status: true } },
        },
      }),
      entitlementService.getEffectiveEntitlements(userId),
    ]);

    if (
      !seekerUser ||
      seekerUser.status !== "ACTIVE" ||
      seekerUser.role !== "JOB_SEEKER" ||
      !seekerUser.jobSeekerProfile ||
      !targetEmployer ||
      targetEmployer.user.status !== "ACTIVE"
    ) {
      return {
        canMessage: false,
        hasRelationship: false,
        hasChatAccess: Boolean(entitlements.chatAccess),
        existingConversationId: null as string | null,
      };
    }

    const [hasRelation, existingConv] = await Promise.all([
      hasJobSeekerEmployerRelationship(
        seekerUser.jobSeekerProfile.id,
        targetEmployer.id
      ),
      prisma.conversation.findFirst({
        where: {
          AND: [
            { participants: { some: { userId } } },
            { participants: { some: { userId: targetEmployer.userId } } },
          ],
        },
        select: { id: true },
      }),
    ]);

    const allowedRelationship = hasRelation || Boolean(existingConv);
    return {
      canMessage: allowedRelationship && Boolean(entitlements.chatAccess),
      hasRelationship: allowedRelationship,
      hasChatAccess: Boolean(entitlements.chatAccess),
      existingConversationId: existingConv?.id ?? null,
    };
  },

  async listShortlistedCandidates(userId: string, query: unknown) {
    const { search } = shortlistedQuerySchema.parse(query);
    const [employer, entitlements] = await Promise.all([
      prisma.employerProfile.findUnique({
        where: { userId },
        select: { id: true, user: { select: { status: true } } },
      }),
      entitlementService.getEffectiveEntitlements(userId),
    ]);

    if (!employer || employer.user.status !== "ACTIVE") {
      throw new AppError("Employer profile not found", 404);
    }

    const applications = await prisma.jobApplication.findMany({
      where: {
        status: { in: ["SHORTLISTED", "INTERVIEW_SCHEDULED", "SELECTED"] },
        job: { employerId: employer.id },
        jobSeeker: {
          user: { status: "ACTIVE" },
          ...(search
            ? {
                OR: [
                  { user: { fullName: { contains: search } } },
                  { designation: { contains: search } },
                  { specialty: { contains: search } },
                ],
              }
            : {}),
        },
      },
      orderBy: { updatedAt: "desc" },
      select: {
        status: true,
        job: { select: { title: true } },
        jobSeeker: {
          select: {
            id: true,
            userId: true,
            designation: true,
            specialty: true,
            user: { select: { fullName: true } },
          },
        },
      },
    });

    // Deduplicate per candidate userId, keeping latest shortlisted application
    const uniqueByUser = new Map<
      string,
      {
        jobSeekerId: string;
        userId: string;
        fullName: string;
        initials: string;
        designation: string;
        specialty: string;
        jobTitle: string;
        applicationStatus: string;
      }
    >();
    for (const app of applications) {
      if (uniqueByUser.has(app.jobSeeker.userId)) continue;
      uniqueByUser.set(app.jobSeeker.userId, {
        jobSeekerId: app.jobSeeker.id,
        userId: app.jobSeeker.userId,
        fullName: app.jobSeeker.user.fullName,
        initials: getInitials(app.jobSeeker.user.fullName),
        designation:
          app.jobSeeker.designation || "Healthcare Professional",
        specialty: app.jobSeeker.specialty || "Healthcare",
        jobTitle: app.job.title,
        applicationStatus: app.status,
      });
    }

    const candidateUserIds = Array.from(uniqueByUser.keys());
    const existingConvByUserId = new Map<string, string>();
    if (candidateUserIds.length > 0) {
      const myConvs = await prisma.conversationParticipant.findMany({
        where: { userId },
        select: {
          conversation: {
            select: {
              id: true,
              participants: { select: { userId: true } },
            },
          },
        },
      });
      for (const row of myConvs) {
        const other = row.conversation.participants.find(
          (p) => p.userId !== userId && uniqueByUser.has(p.userId)
        );
        if (other && !existingConvByUserId.has(other.userId)) {
          existingConvByUserId.set(other.userId, row.conversation.id);
        }
      }
    }

    return {
      chatAccess: Boolean(entitlements.chatAccess),
      hasActivePlan: Boolean(entitlements.hasActivePlan),
      items: Array.from(uniqueByUser.values()).map((c) => ({
        ...c,
        existingConversationId: existingConvByUserId.get(c.userId) ?? null,
      })),
    };
  },

  async createOrGetConversation(userId: string, body: unknown) {
    await entitlementService.assertCapability(prisma, userId, "chatAccess");
    const payload = createConversationSchema.parse(body);

    const sender = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        status: true,
        jobSeekerProfile: { select: { id: true } },
        employerProfile: { select: { id: true, verificationStatus: true } },
      },
    });
    if (!sender || sender.status !== "ACTIVE") {
      throw new AppError("Active account required", 403);
    }

    const target = await resolveTargetUser(payload.participantId, payload.type);
    if (target.id === userId) {
      throw new AppError("You cannot start a conversation with yourself", 400);
    }

    const existing = await prisma.conversation.findFirst({
      where: {
        AND: [
          { participants: { some: { userId } } },
          { participants: { some: { userId: target.id } } },
        ],
      },
      select: { id: true },
    });

    if (existing) {
      return this.getConversationDetails(userId, existing.id);
    }

    const activeBlock = await prisma.userBlock.findFirst({
      where: {
        OR: [
          { blockerUserId: userId, blockedUserId: target.id },
          { blockerUserId: target.id, blockedUserId: userId },
        ],
      },
      select: { id: true },
    });
    if (activeBlock) {
      throw new AppError(
        "Messaging is unavailable because a block exists between these accounts.",
        403
      );
    }

    // Authorize new conversation based on recruitment relationship & privacy rules
    if (sender.role === "JOB_SEEKER" && target.role === "EMPLOYER") {
      if (!sender.jobSeekerProfile || !target.employerProfile) {
        throw new AppError("Unable to verify recruitment relationship", 403);
      }
      const allowed = await hasJobSeekerEmployerRelationship(
        sender.jobSeekerProfile.id,
        target.employerProfile.id
      );
      if (!allowed) {
        throw new AppError(
          "You can only start conversations with employers you have applied to or received a job invitation from.",
          403
        );
      }
    } else if (sender.role === "JOB_SEEKER" && target.role === "JOB_SEEKER") {
      if (!sender.jobSeekerProfile || !target.jobSeekerProfile) {
        throw new AppError("Unable to verify professional profile", 403);
      }
      const connected = await prisma.professionalConnection.findFirst({
        where: {
          status: "ACCEPTED",
          OR: [
            {
              requesterId: sender.jobSeekerProfile.id,
              recipientId: target.jobSeekerProfile.id,
            },
            {
              requesterId: target.jobSeekerProfile.id,
              recipientId: sender.jobSeekerProfile.id,
            },
          ],
        },
        select: { id: true },
      });
      if (!connected) {
        throw new AppError(
          "Connect with this healthcare professional before starting a conversation.",
          403
        );
      }
    } else if (sender.role === "EMPLOYER" && target.role === "JOB_SEEKER") {
      if (!sender.employerProfile || !target.jobSeekerProfile) {
        throw new AppError("Unable to verify candidate relationship", 403);
      }
      const [hasRelation, savedCandidate, empEntitlements] = await Promise.all([
        hasJobSeekerEmployerRelationship(
          target.jobSeekerProfile.id,
          sender.employerProfile.id
        ),
        prisma.savedCandidate.findFirst({
          where: {
            employerId: sender.employerProfile.id,
            jobSeekerId: target.jobSeekerProfile.id,
          },
          select: { id: true },
        }),
        entitlementService.getEffectiveEntitlements(sender.id),
      ]);

      const allowedViaTalentSearch =
        Boolean(target.jobSeekerProfile.visibleToEmployers) &&
        Boolean(empEntitlements.talentSearchAccess);

      if (!hasRelation && !savedCandidate && !allowedViaTalentSearch) {
        throw new AppError(
          "You can only message applicants, saved candidates, or visible professionals via Talent Search.",
          403
        );
      }
    } else {
      throw new AppError(
        "Direct messaging is not permitted between these account types.",
        403
      );
    }

    const conversationId = await prisma.$transaction(async (tx) => {
      const recheck = await tx.conversation.findFirst({
        where: {
          AND: [
            { participants: { some: { userId } } },
            { participants: { some: { userId: target.id } } },
          ],
        },
        select: { id: true },
      });
      if (recheck) return recheck.id;

      const created = await tx.conversation.create({
        data: {
          participants: {
            create: [{ userId }, { userId: target.id }],
          },
        },
        select: { id: true },
      });
      return created.id;
    });

    return this.getConversationDetails(userId, conversationId);
  },

  async getConversationDetails(userId: string, conversationId: string) {
    const membership = await prisma.conversationParticipant.findUnique({
      where: {
        conversationId_userId: { conversationId, userId },
      },
      include: {
        conversation: {
          include: {
            participants: {
              include: {
                user: {
                  select: {
                    id: true,
                    fullName: true,
                    role: true,
                    isVerified: true,
                    lastActiveAt: true,
                    jobSeekerProfile: {
                      select: {
                        id: true,
                        designation: true,
                        profileImage: true,
                        verificationStatus: true,
                      },
                    },
                    employerProfile: {
                      select: {
                        id: true,
                        organizationName: true,
                        designation: true,
                        logo: true,
                        verificationStatus: true,
                      },
                    },
                  },
                },
              },
            },
            messages: {
              orderBy: { createdAt: "asc" },
              take: 50,
            },
          },
        },
      },
    });

    if (!membership) {
      throw new AppError("Conversation not found", 404);
    }

    const otherMember = membership.conversation.participants.find(
      (p) => p.userId !== userId
    );
    if (!otherMember) {
      throw new AppError("Conversation participant missing", 404);
    }

    const unreadCount = membership.conversation.messages.filter(
      (msg) =>
        msg.senderUserId !== userId &&
        (!membership.lastReadAt || msg.createdAt > membership.lastReadAt)
    ).length;

    const blockMap = await getBlockStatusMap(userId, [otherMember.userId]);
    const blockFlags = blockMap.get(otherMember.userId) ?? {
      isBlockedByMe: false,
      hasBlockedMe: false,
    };

    return {
      id: membership.conversation.id,
      participant: formatParticipant(otherMember.user),
      messages: membership.conversation.messages.map((msg) =>
        formatMessageRecord(
          msg,
          userId,
          otherMember.lastReadAt,
          membership.lastReadAt
        )
      ),
      unreadCount,
      isBlockedByMe: blockFlags.isBlockedByMe,
      hasBlockedMe: blockFlags.hasBlockedMe,
      createdAt: membership.conversation.createdAt.toISOString(),
      updatedAt: membership.conversation.lastMessageAt.toISOString(),
    };
  },

  async getMessages(userId: string, conversationId: string, query: unknown) {
    const { cursor, limit } = messagesQuerySchema.parse(query);

    const participants = await prisma.conversationParticipant.findMany({
      where: { conversationId },
      select: { userId: true, lastReadAt: true },
    });
    const membership = participants.find((p) => p.userId === userId);
    if (!membership) {
      throw new AppError("Conversation not found", 404);
    }
    const otherMember = participants.find((p) => p.userId !== userId);

    const rows = await prisma.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: "desc" },
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;

    return {
      items: [...sliced]
        .reverse()
        .map((msg) =>
          formatMessageRecord(
            msg,
            userId,
            otherMember?.lastReadAt,
            membership.lastReadAt
          )
        ),
      nextCursor: hasMore ? sliced[sliced.length - 1]?.id ?? null : null,
      hasMore,
    };
  },

  async sendMessage(
    userId: string,
    conversationId: string,
    body: unknown,
    file?: Express.Multer.File
  ) {
    await entitlementService.assertCapability(prisma, userId, "chatAccess");
    const parsed = sendMessageSchema.parse(body ?? {});
    const content = parsed.content.trim();
    const clientMessageId = parsed.clientMessageId;

    if (!content && !file) {
      throw new AppError(
        "Message text or an attachment is required.",
        400
      );
    }

    const participants = await prisma.conversationParticipant.findMany({
      where: { conversationId },
      include: { user: { select: { id: true, fullName: true, role: true } } },
    });

    const senderMember = participants.find((p) => p.userId === userId);
    if (!senderMember) {
      throw new AppError("Conversation not found", 404);
    }

    const otherMembers = participants.filter((p) => p.userId !== userId);
    const otherUserIds = otherMembers.map((p) => p.userId);
    if (otherUserIds.length > 0) {
      const activeBlock = await prisma.userBlock.findFirst({
        where: {
          OR: [
            { blockerUserId: userId, blockedUserId: { in: otherUserIds } },
            { blockerUserId: { in: otherUserIds }, blockedUserId: userId },
          ],
        },
        select: { blockerUserId: true },
      });
      if (activeBlock) {
        if (activeBlock.blockerUserId === userId) {
          throw new AppError(
            "You have blocked this user. Unblock them to send messages.",
            403
          );
        }
        throw new AppError(
          "You cannot send messages in this conversation.",
          403
        );
      }
    }

    // Idempotent duplicate protection on socket retry / reconnect
    if (clientMessageId) {
      const existingDup = await prisma.message.findFirst({
        where: { conversationId, senderUserId: userId, clientMessageId },
      });
      if (existingDup) {
        return formatMessageRecord(existingDup, userId);
      }
    }

    let attachmentMeta: {
      attachmentName: string;
      attachmentPath: string;
      attachmentMimeType: string;
      attachmentSizeBytes: number;
    } | null = null;

    if (file) {
      const ext = validateChatAttachmentBuffer(
        file.buffer,
        file.mimetype,
        file.originalname
      );
      const saved = await savePrivateFile({
        folder: "chat-attachments",
        ownerId: userId,
        originalName: file.originalname,
        buffer: file.buffer,
        extension: ext,
      });
      attachmentMeta = {
        attachmentName: saved.safeFileName,
        attachmentPath: saved.storagePath,
        attachmentMimeType: file.mimetype,
        attachmentSizeBytes: file.size,
      };
    }

    let msg;
    try {
      msg = await prisma.$transaction(async (tx) => {
        const created = await tx.message.create({
          data: {
            conversationId,
            senderUserId: userId,
            content: content || (attachmentMeta ? `Sent attachment: ${attachmentMeta.attachmentName}` : ""),
            clientMessageId: clientMessageId ?? null,
            ...(attachmentMeta ?? {}),
          },
        });

        const now = new Date();
        await tx.conversation.update({
          where: { id: conversationId },
          data: { lastMessageAt: now },
        });

        await tx.conversationParticipant.update({
          where: { id: senderMember.id },
          data: { lastReadAt: now },
        });

        await tx.user.update({
          where: { id: userId },
          data: { lastActiveAt: now },
        });

        const notifPreview =
          content.slice(0, 120) ||
          (attachmentMeta ? `Attachment: ${attachmentMeta.attachmentName}` : "New message");

        for (const other of otherMembers) {
          const targetPath =
            other.user.role === "EMPLOYER"
              ? "/employer/messages"
              : "/job-seeker/messages";

          await createNotification(tx, {
            userId: other.userId,
            type: "NEW_MESSAGE",
            title: `New message from ${senderMember.user.fullName}`,
            message: notifPreview,
            link: targetPath,
            entityType: "Conversation",
            entityId: conversationId,
          });
        }

        return created;
      });
    } catch (err) {
      if (
        clientMessageId &&
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        const existingDup = await prisma.message.findFirst({
          where: { conversationId, senderUserId: userId, clientMessageId },
        });
        if (existingDup) {
          return formatMessageRecord(existingDup, userId);
        }
      }
      throw err;
    }

    const selfPayload = formatMessageRecord(msg, userId);
    const peerPayload = (peerId: string) => formatMessageRecord(msg, peerId);

    emitToUser(userId, "message:new", {
      conversationId,
      message: selfPayload,
    });
    for (const other of otherMembers) {
      emitToUser(other.userId, "message:new", {
        conversationId,
        message: peerPayload(other.userId),
      });
      emitToUser(other.userId, "conversation:updated", { conversationId });
    }
    emitToUser(userId, "conversation:updated", { conversationId });

    return selfPayload;
  },

  async getAttachmentStreamInfo(
    userId: string,
    conversationId: string,
    messageId: string
  ) {
    const membership = await prisma.conversationParticipant.findUnique({
      where: {
        conversationId_userId: { conversationId, userId },
      },
      select: { id: true },
    });
    if (!membership) {
      throw new AppError("Conversation not found", 404);
    }

    const message = await prisma.message.findFirst({
      where: { id: messageId, conversationId },
      select: {
        id: true,
        attachmentName: true,
        attachmentPath: true,
        attachmentMimeType: true,
      },
    });

    if (!message || !message.attachmentPath || !message.attachmentName) {
      throw new AppError("Message attachment not found", 404);
    }

    return {
      storagePath: message.attachmentPath,
      fileName: message.attachmentName,
      mimeType: message.attachmentMimeType || "application/octet-stream",
    };
  },

  async markAsRead(userId: string, conversationId: string) {
    const readAt = new Date();
    const updated = await prisma.conversationParticipant.updateMany({
      where: { conversationId, userId },
      data: { lastReadAt: readAt },
    });
    if (updated.count === 0) {
      throw new AppError("Conversation not found", 404);
    }

    const others = await prisma.conversationParticipant.findMany({
      where: { conversationId, userId: { not: userId } },
      select: { userId: true },
    });
    for (const peer of others) {
      emitToUser(peer.userId, "conversation:read_receipt", {
        conversationId,
        readerUserId: userId,
        readAt: readAt.toISOString(),
      });
    }
    emitToUser(userId, "conversation:updated", { conversationId });
  },

  async markAllAsRead(userId: string) {
    await prisma.conversationParticipant.updateMany({
      where: { userId },
      data: { lastReadAt: new Date() },
    });
  },

  async blockParticipant(userId: string, conversationId: string) {
    const participants = await prisma.conversationParticipant.findMany({
      where: { conversationId },
      select: { userId: true },
    });
    if (!participants.some((p) => p.userId === userId)) {
      throw new AppError("Conversation not found", 404);
    }
    const other = participants.find((p) => p.userId !== userId);
    if (!other) {
      throw new AppError("Conversation participant missing", 404);
    }

    await prisma.$transaction(async (tx) => {
      await tx.userBlock.upsert({
        where: {
          blockerUserId_blockedUserId: {
            blockerUserId: userId,
            blockedUserId: other.userId,
          },
        },
        update: {},
        create: {
          blockerUserId: userId,
          blockedUserId: other.userId,
        },
      });

      await recordAuditLog(tx, {
        actorUserId: userId,
        action: "USER_BLOCKED",
        entityType: "UserBlock",
        entityId: other.userId,
        metadata: { conversationId },
      });
    });

    return this.getConversationDetails(userId, conversationId);
  },

  async unblockParticipant(userId: string, conversationId: string) {
    const participants = await prisma.conversationParticipant.findMany({
      where: { conversationId },
      select: { userId: true },
    });
    if (!participants.some((p) => p.userId === userId)) {
      throw new AppError("Conversation not found", 404);
    }
    const other = participants.find((p) => p.userId !== userId);
    if (!other) {
      throw new AppError("Conversation participant missing", 404);
    }

    await prisma.$transaction(async (tx) => {
      await tx.userBlock.deleteMany({
        where: {
          blockerUserId: userId,
          blockedUserId: other.userId,
        },
      });

      await recordAuditLog(tx, {
        actorUserId: userId,
        action: "USER_UNBLOCKED",
        entityType: "UserBlock",
        entityId: other.userId,
        metadata: { conversationId },
      });
    });

    return this.getConversationDetails(userId, conversationId);
  },

  async reportParticipant(
    userId: string,
    conversationId: string,
    body: unknown
  ) {
    const payload = reportUserSchema.parse(body);
    const participants = await prisma.conversationParticipant.findMany({
      where: { conversationId },
      include: {
        user: { select: { id: true, fullName: true, role: true } },
      },
    });
    if (!participants.some((p) => p.userId === userId)) {
      throw new AppError("Conversation not found", 404);
    }
    const other = participants.find((p) => p.userId !== userId);
    if (!other) {
      throw new AppError("Conversation participant missing", 404);
    }

    const existingOpen = await prisma.userReport.findFirst({
      where: {
        reporterUserId: userId,
        reportedUserId: other.userId,
        status: { in: ["OPEN", "UNDER_REVIEW"] },
      },
      select: { id: true },
    });
    if (existingOpen) {
      throw new AppError(
        "You already have an active report under review for this user.",
        409
      );
    }

    return prisma.$transaction(async (tx) => {
      const report = await tx.userReport.create({
        data: {
          reporterUserId: userId,
          reportedUserId: other.userId,
          conversationId,
          reason: payload.reason,
          description: payload.description?.trim() || null,
          status: "OPEN",
        },
      });

      const admins = await tx.user.findMany({
        where: { role: "ADMIN", status: "ACTIVE" },
        select: { id: true },
      });
      for (const admin of admins) {
        await createNotification(tx, {
          userId: admin.id,
          type: "SYSTEM",
          title: "New Chat Safety Report",
          message: `A user report (${payload.reason.replaceAll("_", " ")}) was submitted for moderation review.`,
          link: "/admin/audit-logs",
          entityType: "UserReport",
          entityId: report.id,
        });
      }

      await recordAuditLog(tx, {
        actorUserId: userId,
        action: "USER_REPORTED",
        entityType: "UserReport",
        entityId: report.id,
        metadata: {
          reportedUserId: other.userId,
          conversationId,
          reason: payload.reason,
        },
      });

      return {
        id: report.id,
        reason: report.reason,
        status: report.status,
        createdAt: report.createdAt.toISOString(),
      };
    });
  },
};

