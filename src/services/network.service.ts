import { z } from "zod";
import { prisma } from "../config/database";
import { Prisma } from "../generated/prisma/client";
import { AppError } from "../utils/AppError";
import { createNotification } from "./notification.service";

const networkQuerySchema = z.object({
  search: z.string().trim().optional(),
  specialty: z.string().trim().optional(),
  location: z.string().trim().optional(),
  verifiedOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

const sendConnectionSchema = z.object({
  professionalId: z.string().uuid("Valid professional ID is required"),
  message: z.string().trim().max(500).optional(),
});

const respondConnectionSchema = z.object({
  status: z.enum(["ACCEPTED", "DECLINED"]),
});

const avatarPalette = [
  "bg-emerald-100 text-emerald-700",
  "bg-blue-100 text-blue-700",
  "bg-violet-100 text-violet-700",
  "bg-orange-100 text-orange-700",
];

function getInitials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p.charAt(0).toUpperCase())
      .join("") || "HP"
  );
}

async function getMyProfile(userId: string) {
  const profile = await prisma.jobSeekerProfile.findUnique({
    where: { userId },
    include: { user: { select: { fullName: true } } },
  });
  if (!profile) throw new AppError("Job seeker profile not found", 404);
  return profile;
}

function formatProfessionalCard(
  p: Prisma.JobSeekerProfileGetPayload<{
    include: {
      user: { select: { fullName: true } };
      education: true;
      skills: true;
    };
  }>,
  index: number,
  connectionStatus: "NONE" | "REQUEST_SENT" | "REQUEST_RECEIVED" | "CONNECTED",
  connectionId?: string
) {
  return {
    id: p.id,
    userId: p.userId,
    fullName: p.user.fullName,
    initials: getInitials(p.user.fullName),
    designation: p.designation ?? "Healthcare Professional",
    specialty: p.specialty ?? "Healthcare",
    qualification:
      p.education.map((e) => e.degree).join(", ") || "Verified Qualification",
    experienceYears: p.experienceYears,
    location:
      [p.city, p.state].filter(Boolean).join(", ") || p.country || "India",
    rating: 0,
    reviewCount: 0,
    isVerified: p.verificationStatus === "VERIFIED",
    availability: p.openToWork ? "OPEN_TO_WORK" : "NOT_AVAILABLE",
    skills: p.skills.map((s) => s.name),
    profileImage: p.profileImage ?? undefined,
    avatarColor: avatarPalette[index % avatarPalette.length],
    connectionStatus,
    connectionId,
  };
}

export const networkService = {
  async listProfessionals(userId: string, query: unknown) {
    const me = await getMyProfile(userId);
    const { search, specialty, location, verifiedOnly, page, limit } =
      networkQuerySchema.parse(query);

    const conditions: Prisma.JobSeekerProfileWhereInput[] = [
      { id: { not: me.id } },
      { visibleToEmployers: true },
      { user: { status: "ACTIVE", role: "JOB_SEEKER" } },
    ];
    if (verifiedOnly) conditions.push({ verificationStatus: "VERIFIED" });
    if (specialty) conditions.push({ specialty: { contains: specialty } });
    if (location) {
      conditions.push({
        OR: [
          { city: { contains: location } },
          { state: { contains: location } },
          { country: { contains: location } },
        ],
      });
    }
    if (search) {
      conditions.push({
        OR: [
          { user: { fullName: { contains: search } } },
          { designation: { contains: search } },
          { specialty: { contains: search } },
          { skills: { some: { name: { contains: search } } } },
        ],
      });
    }

    const where: Prisma.JobSeekerProfileWhereInput = { AND: conditions };

    const [rows, total, myConnections] = await Promise.all([
      prisma.jobSeekerProfile.findMany({
        where,
        orderBy: [{ verificationStatus: "desc" }, { experienceYears: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
        include: {
          user: { select: { fullName: true } },
          education: true,
          skills: true,
        },
      }),
      prisma.jobSeekerProfile.count({ where }),
      prisma.professionalConnection.findMany({
        where: {
          OR: [{ requesterId: me.id }, { recipientId: me.id }],
          status: { in: ["PENDING", "ACCEPTED"] },
        },
      }),
    ]);

    const connMap = new Map<
      string,
      { status: "REQUEST_SENT" | "REQUEST_RECEIVED" | "CONNECTED"; id: string }
    >();
    for (const c of myConnections) {
      const otherId = c.requesterId === me.id ? c.recipientId : c.requesterId;
      if (c.status === "ACCEPTED") {
        connMap.set(otherId, { status: "CONNECTED", id: c.id });
      } else if (c.requesterId === me.id) {
        connMap.set(otherId, { status: "REQUEST_SENT", id: c.id });
      } else {
        connMap.set(otherId, { status: "REQUEST_RECEIVED", id: c.id });
      }
    }

    return {
      items: rows.map((p, idx) => {
        const rel = connMap.get(p.id);
        return formatProfessionalCard(
          p,
          idx,
          rel?.status ?? "NONE",
          rel?.id
        );
      }),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async getSummary(userId: string) {
    const me = await getMyProfile(userId);
    const [totalConnections, incomingRequests, outgoingRequests] =
      await Promise.all([
        prisma.professionalConnection.count({
          where: {
            OR: [{ requesterId: me.id }, { recipientId: me.id }],
            status: "ACCEPTED",
          },
        }),
        prisma.professionalConnection.count({
          where: { recipientId: me.id, status: "PENDING" },
        }),
        prisma.professionalConnection.count({
          where: { requesterId: me.id, status: "PENDING" },
        }),
      ]);
    return { totalConnections, incomingRequests, outgoingRequests };
  },

  async listConnections(userId: string, query: unknown) {
    const me = await getMyProfile(userId);
    const { page, limit } = networkQuerySchema.parse(query);

    const where: Prisma.ProfessionalConnectionWhereInput = {
      OR: [{ requesterId: me.id }, { recipientId: me.id }],
      status: "ACCEPTED",
    };

    const [rows, total] = await Promise.all([
      prisma.professionalConnection.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          requester: {
            include: {
              user: { select: { fullName: true } },
              education: true,
              skills: true,
            },
          },
          recipient: {
            include: {
              user: { select: { fullName: true } },
              education: true,
              skills: true,
            },
          },
        },
      }),
      prisma.professionalConnection.count({ where }),
    ]);

    return {
      items: rows.map((c, idx) => {
        const other = c.requesterId === me.id ? c.recipient : c.requester;
        return formatProfessionalCard(other, idx, "CONNECTED", c.id);
      }),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async getReceivedRequests(userId: string) {
    const me = await getMyProfile(userId);
    const rows = await prisma.professionalConnection.findMany({
      where: { recipientId: me.id, status: "PENDING" },
      orderBy: { createdAt: "desc" },
      include: {
        requester: {
          select: {
            id: true,
            designation: true,
            specialty: true,
            city: true,
            state: true,
            profileImage: true,
            verificationStatus: true,
            user: { select: { fullName: true } },
          },
        },
      },
    });

    return rows.map((r) => ({
      id: r.id,
      professionalId: r.requesterId,
      direction: "INCOMING" as const,
      status: r.status,
      message: r.message ?? undefined,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      professional: {
        id: r.requester.id,
        fullName: r.requester.user.fullName,
        initials: getInitials(r.requester.user.fullName),
        designation: r.requester.designation ?? "",
        specialty: r.requester.specialty ?? "",
        location: [r.requester.city, r.requester.state]
          .filter(Boolean)
          .join(", "),
        profileImage: r.requester.profileImage ?? undefined,
        isVerified: r.requester.verificationStatus === "VERIFIED",
      },
    }));
  },

  async getSentRequests(userId: string) {
    const me = await getMyProfile(userId);
    const rows = await prisma.professionalConnection.findMany({
      where: { requesterId: me.id, status: "PENDING" },
      orderBy: { createdAt: "desc" },
      include: {
        recipient: {
          select: {
            id: true,
            designation: true,
            specialty: true,
            city: true,
            state: true,
            profileImage: true,
            verificationStatus: true,
            user: { select: { fullName: true } },
          },
        },
      },
    });

    return rows.map((r) => ({
      id: r.id,
      professionalId: r.recipientId,
      direction: "OUTGOING" as const,
      status: r.status,
      message: r.message ?? undefined,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      professional: {
        id: r.recipient.id,
        fullName: r.recipient.user.fullName,
        initials: getInitials(r.recipient.user.fullName),
        designation: r.recipient.designation ?? "",
        specialty: r.recipient.specialty ?? "",
        location: [r.recipient.city, r.recipient.state]
          .filter(Boolean)
          .join(", "),
        profileImage: r.recipient.profileImage ?? undefined,
        isVerified: r.recipient.verificationStatus === "VERIFIED",
      },
    }));
  },

  async sendRequest(userId: string, body: unknown) {
    const payload = sendConnectionSchema.parse(body);
    const me = await getMyProfile(userId);

    if (payload.professionalId === me.id) {
      throw new AppError("You cannot connect with yourself", 400);
    }

    const target = await prisma.jobSeekerProfile.findFirst({
      where: {
        id: payload.professionalId,
        visibleToEmployers: true,
        user: { status: "ACTIVE" },
      },
      select: { id: true, userId: true },
    });
    if (!target) {
      throw new AppError("Professional profile not found or private", 404);
    }

    const existing = await prisma.professionalConnection.findFirst({
      where: {
        OR: [
          { requesterId: me.id, recipientId: target.id },
          { requesterId: target.id, recipientId: me.id },
        ],
        status: { in: ["PENDING", "ACCEPTED"] },
      },
    });

    if (existing) {
      throw new AppError(
        existing.status === "ACCEPTED"
          ? "You are already connected"
          : "A connection request already exists",
        409
      );
    }

    return prisma.$transaction(async (tx) => {
      // Remove any old declined/cancelled record in same direction so unique key stays clean
      await tx.professionalConnection.deleteMany({
        where: {
          requesterId: me.id,
          recipientId: target.id,
          status: { in: ["DECLINED", "CANCELLED"] },
        },
      });

      const created = await tx.professionalConnection.create({
        data: {
          requesterId: me.id,
          recipientId: target.id,
          status: "PENDING",
          message: payload.message || null,
        },
      });

      await createNotification(tx, {
        userId: target.userId,
        type: "CONNECTION_REQUEST",
        title: "New Connection Request",
        message: `${me.user.fullName} sent you a connection request.`,
        link: "/job-seeker/network",
        entityType: "ProfessionalConnection",
        entityId: created.id,
      });

      return {
        id: created.id,
        professionalId: created.recipientId,
        direction: "OUTGOING" as const,
        status: created.status,
        message: created.message ?? undefined,
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
      };
    });
  },

  async respondToRequest(userId: string, requestId: string, body: unknown) {
    const payload = respondConnectionSchema.parse(body);
    const me = await getMyProfile(userId);

    return prisma.$transaction(async (tx) => {
      const reqRecord = await tx.professionalConnection.findFirst({
        where: { id: requestId, recipientId: me.id, status: "PENDING" },
        include: { requester: { select: { userId: true } } },
      });
      if (!reqRecord) {
        throw new AppError("Connection request not found", 404);
      }

      const claimed = await tx.professionalConnection.updateMany({
        where: { id: reqRecord.id, recipientId: me.id, status: "PENDING" },
        data: { status: payload.status },
      });
      if (claimed.count === 0) {
        throw new AppError("Connection request not found", 404);
      }

      const updated = await tx.professionalConnection.findUniqueOrThrow({
        where: { id: reqRecord.id },
      });

      if (payload.status === "ACCEPTED") {
        await createNotification(tx, {
          userId: reqRecord.requester.userId,
          type: "CONNECTION_ACCEPTED",
          title: "Connection Request Accepted",
          message: `${me.user.fullName} accepted your connection request.`,
          link: "/job-seeker/network",
          entityType: "ProfessionalConnection",
          entityId: updated.id,
        });
      }

      return {
        id: updated.id,
        professionalId: updated.requesterId,
        direction: "INCOMING" as const,
        status: updated.status,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      };
    });
  },

  async cancelRequest(userId: string, requestId: string) {
    const me = await getMyProfile(userId);
    const reqRecord = await prisma.professionalConnection.findFirst({
      where: { id: requestId, requesterId: me.id, status: "PENDING" },
    });
    if (!reqRecord) {
      throw new AppError("Connection request not found", 404);
    }

    const updated = await prisma.professionalConnection.update({
      where: { id: reqRecord.id },
      data: { status: "CANCELLED" },
    });

    return {
      id: updated.id,
      professionalId: updated.recipientId,
      direction: "OUTGOING" as const,
      status: updated.status,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  },

  async removeConnection(userId: string, connectionId: string) {
    const me = await getMyProfile(userId);
    const deleted = await prisma.professionalConnection.deleteMany({
      where: {
        id: connectionId,
        status: "ACCEPTED",
        OR: [{ requesterId: me.id }, { recipientId: me.id }],
      },
    });
    if (deleted.count === 0) {
      throw new AppError("Connection not found", 404);
    }
  },
};

