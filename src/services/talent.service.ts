import { z } from "zod";
import { prisma } from "../config/database";
import { Prisma } from "../generated/prisma/client";
import { AppError } from "../utils/AppError";
import { entitlementService } from "./entitlement.service";
import { createNotification } from "./notification.service";

const talentSearchQuerySchema = z.object({
  search: z.string().trim().optional(),
  specialty: z.string().trim().optional(),
  location: z.string().trim().optional(),
  qualification: z.string().trim().optional(),
  skill: z.string().trim().optional(),
  availability: z.string().trim().optional(),
  minExperience: z.coerce.number().int().min(0).optional(),
  verifiedOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  openToWorkOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

const sendInvitationSchema = z.object({
  jobId: z.string().uuid("Valid job ID is required"),
  jobSeekerId: z.string().uuid("Valid candidate ID is required"),
  recruiterName: z.string().trim().max(150).optional(),
  recruiterDesignation: z.string().trim().max(150).optional(),
  message: z.string().trim().min(10, "Message must be at least 10 characters").max(2000),
  expiresInDays: z.coerce.number().int().min(1).max(60).default(14),
});

const invitationQuerySchema = z.object({
  search: z.string().trim().optional(),
  status: z
    .enum(["PENDING", "ACCEPTED", "DECLINED", "EXPIRED", "CANCELLED"])
    .optional(),
  unreadOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const respondInvitationSchema = z.object({
  status: z.enum(["ACCEPTED", "DECLINED"]),
  responseMessage: z.string().trim().max(1000).optional(),
});

const saveCandidateSchema = z.object({
  notes: z.string().trim().max(1000).optional(),
});

async function getEmployerOrFail(userId: string) {
  const employer = await prisma.employerProfile.findUnique({
    where: { userId },
    include: { user: { select: { fullName: true } } },
  });
  if (!employer) throw new AppError("Employer profile not found", 404);
  return employer;
}

async function getJobSeekerOrFail(userId: string) {
  const profile = await prisma.jobSeekerProfile.findUnique({
    where: { userId },
    include: { user: { select: { fullName: true } } },
  });
  if (!profile) throw new AppError("Job seeker profile not found", 404);
  return profile;
}

function formatInvitation(
  inv: Prisma.JobInvitationGetPayload<{
    include: {
      job: {
        include: {
          qualifications: true;
        };
      };
      employer: true;
    };
  }>
) {
  const now = Date.now();
  const effectiveStatus =
    inv.status === "PENDING" && inv.expiresAt.getTime() <= now
      ? "EXPIRED"
      : inv.status;

  return {
    id: inv.id,
    jobId: inv.jobId,
    jobTitle: inv.job.title,
    employerId: inv.employerId,
    employerName: inv.employer.organizationName,
    employerLogo: inv.employer.logo ?? undefined,
    isVerified: inv.employer.verificationStatus === "VERIFIED",
    location: [inv.job.city, inv.job.state, inv.job.country]
      .filter(Boolean)
      .join(", "),
    specialty: inv.job.specialty,
    jobType: inv.job.jobType,
    experience:
      inv.job.experienceMax !== null
        ? `${inv.job.experienceMin}-${inv.job.experienceMax} years`
        : `${inv.job.experienceMin}+ years`,
    salaryMin:
      inv.job.showSalary && inv.job.salaryMin !== null
        ? Number(inv.job.salaryMin)
        : 0,
    salaryMax:
      inv.job.showSalary && inv.job.salaryMax !== null
        ? Number(inv.job.salaryMax)
        : 0,
    currency: inv.job.currency,
    recruiterName: inv.recruiterName,
    recruiterDesignation: inv.recruiterDesignation ?? "",
    message: inv.message,
    responseMessage: inv.responseMessage ?? undefined,
    requirements: inv.job.qualifications.map((q) => q.qualification),
    status: effectiveStatus,
    receivedAt: inv.createdAt.toISOString(),
    expiresAt: inv.expiresAt.toISOString(),
    respondedAt: inv.respondedAt?.toISOString(),
    isRead: inv.isRead,
  };
}

export const talentService = {
  async searchTalent(userId: string, query: unknown) {
    const employer = await getEmployerOrFail(userId);
    await entitlementService.assertCapability(
      prisma,
      userId,
      "talentSearchAccess",
      "EMPLOYER"
    );
    const {
      search,
      specialty,
      location,
      qualification,
      skill,
      availability,
      minExperience,
      verifiedOnly,
      openToWorkOnly,
      page,
      limit,
    } = talentSearchQuerySchema.parse(query);

    const conditions: Prisma.JobSeekerProfileWhereInput[] = [
      { visibleToEmployers: true },
      { user: { status: "ACTIVE", role: "JOB_SEEKER" } },
    ];

    if (verifiedOnly) conditions.push({ verificationStatus: "VERIFIED" });
    if (openToWorkOnly) conditions.push({ openToWork: true });
    if (specialty) conditions.push({ specialty: { contains: specialty } });
    if (availability) conditions.push({ availability: { contains: availability } });
    if (minExperience !== undefined) {
      conditions.push({ experienceYears: { gte: minExperience } });
    }
    if (location) {
      conditions.push({
        OR: [
          { city: { contains: location } },
          { state: { contains: location } },
          { country: { contains: location } },
          { preferredLocation: { contains: location } },
        ],
      });
    }
    if (qualification) {
      conditions.push({
        education: { some: { degree: { contains: qualification } } },
      });
    }
    if (skill) {
      conditions.push({
        skills: { some: { name: { contains: skill } } },
      });
    }
    if (search) {
      conditions.push({
        OR: [
          { user: { fullName: { contains: search } } },
          { designation: { contains: search } },
          { specialty: { contains: search } },
          { professionalSummary: { contains: search } },
          { skills: { some: { name: { contains: search } } } },
        ],
      });
    }

    const where: Prisma.JobSeekerProfileWhereInput = { AND: conditions };

    const [rows, total, savedRows] = await Promise.all([
      prisma.jobSeekerProfile.findMany({
        where,
        orderBy: [{ verificationStatus: "desc" }, { experienceYears: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
        include: {
          user: {
            select: { id: true, fullName: true, email: true, phone: true },
          },
          education: { orderBy: { graduationYear: "desc" } },
          skills: true,
        },
      }),
      prisma.jobSeekerProfile.count({ where }),
      prisma.savedCandidate.findMany({
        where: { employerId: employer.id },
        select: { jobSeekerId: true },
      }),
    ]);

    const savedSet = new Set(savedRows.map((s) => s.jobSeekerId));

    return {
      items: rows.map((p) => ({
        id: p.id,
        userId: p.userId,
        fullName: p.user.fullName,
        email: p.showContactDetails ? p.user.email : undefined,
        phone: p.showContactDetails ? (p.user.phone ?? undefined) : undefined,
        profileImage: p.profileImage ?? "",
        designation: p.designation ?? "Healthcare Professional",
        specialty: p.specialty ?? "General",
        qualification: p.education.map((e) => e.degree).join(", ") || "Healthcare Qualification",
        experienceYears: p.experienceYears,
        location: [p.city, p.state, p.country].filter(Boolean).join(", "),
        availability: p.availability ?? "",
        openToWork: p.openToWork,
        isVerified: p.verificationStatus === "VERIFIED",
        skills: p.skills.map((s) => s.name),
        summary: p.professionalSummary ?? "",
        isSaved: savedSet.has(p.id),
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async listSavedCandidates(userId: string) {
    const employer = await getEmployerOrFail(userId);
    const rows = await prisma.savedCandidate.findMany({
      where: { employerId: employer.id },
      orderBy: { savedAt: "desc" },
      include: {
        jobSeeker: {
          include: {
            user: {
              select: { id: true, fullName: true, email: true, phone: true },
            },
            education: { orderBy: { graduationYear: "desc" } },
            skills: true,
          },
        },
      },
    });

    return rows.map((r) => ({
      id: r.id,
      jobSeekerId: r.jobSeekerId,
      notes: r.notes ?? "",
      savedAt: r.savedAt.toISOString(),
      candidate: {
        id: r.jobSeeker.id,
        userId: r.jobSeeker.userId,
        fullName: r.jobSeeker.user.fullName,
        email: r.jobSeeker.showContactDetails
          ? r.jobSeeker.user.email
          : undefined,
        phone: r.jobSeeker.showContactDetails
          ? (r.jobSeeker.user.phone ?? undefined)
          : undefined,
        profileImage: r.jobSeeker.profileImage ?? "",
        designation: r.jobSeeker.designation ?? "",
        specialty: r.jobSeeker.specialty ?? "",
        qualification:
          r.jobSeeker.education.map((e) => e.degree).join(", ") || "",
        experienceYears: r.jobSeeker.experienceYears,
        location: [r.jobSeeker.city, r.jobSeeker.state]
          .filter(Boolean)
          .join(", "),
        isVerified: r.jobSeeker.verificationStatus === "VERIFIED",
        openToWork: r.jobSeeker.openToWork,
        skills: r.jobSeeker.skills.map((s) => s.name),
      },
    }));
  },

  async saveCandidate(userId: string, jobSeekerId: string, body: unknown) {
    const employer = await getEmployerOrFail(userId);
    const { notes } = saveCandidateSchema.parse(body ?? {});

    const candidate = await prisma.jobSeekerProfile.findFirst({
      where: {
        id: jobSeekerId,
        visibleToEmployers: true,
        user: { status: "ACTIVE" },
      },
      select: { id: true },
    });
    if (!candidate) {
      throw new AppError("Candidate not found or private", 404);
    }

    return prisma.savedCandidate.upsert({
      where: {
        employerId_jobSeekerId: {
          employerId: employer.id,
          jobSeekerId,
        },
      },
      create: {
        employerId: employer.id,
        jobSeekerId,
        notes: notes || null,
      },
      update: {
        ...(notes !== undefined ? { notes: notes || null } : {}),
      },
    });
  },

  async removeSavedCandidate(userId: string, jobSeekerId: string) {
    const employer = await getEmployerOrFail(userId);
    await prisma.savedCandidate.deleteMany({
      where: { employerId: employer.id, jobSeekerId },
    });
  },

  // Employer invitations
  async sendInvitation(userId: string, body: unknown) {
    const payload = sendInvitationSchema.parse(body);
    const employer = await getEmployerOrFail(userId);

    return prisma.$transaction(async (tx) => {
      const job = await tx.job.findFirst({
        where: {
          id: payload.jobId,
          employerId: employer.id,
          status: "PUBLISHED",
          vacancies: { gt: 0 },
          OR: [
            { applicationDeadline: null },
            { applicationDeadline: { gt: new Date() } },
          ],
        },
        select: { id: true, title: true },
      });
      if (!job) {
        throw new AppError(
          "Active published job not found for your organization",
          404
        );
      }

      const candidate = await tx.jobSeekerProfile.findFirst({
        where: {
          id: payload.jobSeekerId,
          visibleToEmployers: true,
          user: { status: "ACTIVE" },
        },
        select: { id: true, userId: true },
      });
      if (!candidate) {
        throw new AppError("Candidate not found or unavailable", 404);
      }

      const existingPending = await tx.jobInvitation.findFirst({
        where: {
          jobId: job.id,
          jobSeekerId: candidate.id,
          status: "PENDING",
          expiresAt: { gt: new Date() },
        },
      });
      if (existingPending) {
        throw new AppError(
          "An active invitation has already been sent for this job",
          409
        );
      }

      const expiresAt = new Date(
        Date.now() + payload.expiresInDays * 24 * 60 * 60 * 1000
      );

      const invitation = await tx.jobInvitation.create({
        data: {
          jobId: job.id,
          employerId: employer.id,
          jobSeekerId: candidate.id,
          recruiterName: payload.recruiterName || employer.user.fullName,
          recruiterDesignation:
            payload.recruiterDesignation || employer.designation || "Recruiter",
          message: payload.message,
          expiresAt,
        },
        include: {
          job: { include: { qualifications: true } },
          employer: true,
        },
      });

      await createNotification(tx, {
        userId: candidate.userId,
        type: "JOB_INVITATION",
        title: "New Job Invitation",
        message: `${employer.organizationName} invited you to apply for ${job.title}.`,
        link: "/job-seeker/invitations",
        entityType: "JobInvitation",
        entityId: invitation.id,
      });

      return formatInvitation(invitation);
    });
  },

  async listEmployerInvitations(userId: string) {
    const employer = await getEmployerOrFail(userId);
    const rows = await prisma.jobInvitation.findMany({
      where: { employerId: employer.id },
      orderBy: { createdAt: "desc" },
      include: {
        job: { include: { qualifications: true } },
        employer: true,
        jobSeeker: {
          select: {
            id: true,
            designation: true,
            user: { select: { fullName: true } },
          },
        },
      },
    });

    return rows.map((r) => ({
      ...formatInvitation(r),
      candidateName: r.jobSeeker.user.fullName,
      candidateDesignation: r.jobSeeker.designation ?? "",
    }));
  },

  // Job Seeker invitations
  async listJobSeekerInvitations(userId: string, query: unknown) {
    const { search, status, unreadOnly, page, limit } =
      invitationQuerySchema.parse(query);
    const profile = await getJobSeekerOrFail(userId);

    const where: Prisma.JobInvitationWhereInput = {
      jobSeekerId: profile.id,
      ...(status ? { status } : {}),
      ...(unreadOnly ? { isRead: false } : {}),
      ...(search
        ? {
            OR: [
              { job: { title: { contains: search } } },
              { employer: { organizationName: { contains: search } } },
            ],
          }
        : {}),
    };

    const [rows, total, unreadCount] = await Promise.all([
      prisma.jobInvitation.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          job: { include: { qualifications: true } },
          employer: true,
        },
      }),
      prisma.jobInvitation.count({ where }),
      prisma.jobInvitation.count({
        where: { jobSeekerId: profile.id, isRead: false },
      }),
    ]);

    return {
      invitations: rows.map(formatInvitation),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      unreadCount,
    };
  },

  async getJobSeekerInvitationDetails(userId: string, invitationId: string) {
    const profile = await getJobSeekerOrFail(userId);
    const inv = await prisma.jobInvitation.findFirst({
      where: { id: invitationId, jobSeekerId: profile.id },
      include: {
        job: { include: { qualifications: true } },
        employer: true,
      },
    });
    if (!inv) throw new AppError("Invitation not found", 404);
    return formatInvitation(inv);
  },

  async respondToInvitation(
    userId: string,
    invitationId: string,
    body: unknown
  ) {
    const payload = respondInvitationSchema.parse(body);
    const profile = await getJobSeekerOrFail(userId);

    const updated = await prisma.$transaction(async (tx) => {
      const inv = await tx.jobInvitation.findFirst({
        where: { id: invitationId, jobSeekerId: profile.id },
        include: {
          job: { select: { title: true } },
          employer: { select: { userId: true } },
        },
      });

      if (!inv) throw new AppError("Invitation not found", 404);
      if (inv.status !== "PENDING") {
        throw new AppError("This invitation has already been responded to", 400);
      }
      if (inv.expiresAt <= new Date()) {
        await tx.jobInvitation.update({
          where: { id: inv.id },
          data: { status: "EXPIRED" },
        });
        throw new AppError("This invitation has expired", 400);
      }

      const claimed = await tx.jobInvitation.updateMany({
        where: { id: inv.id, status: "PENDING" },
        data: {
          status: payload.status,
          responseMessage: payload.responseMessage || null,
          respondedAt: new Date(),
          isRead: true,
        },
      });
      if (claimed.count === 0) {
        throw new AppError("This invitation has already been responded to", 400);
      }

      const next = await tx.jobInvitation.findUniqueOrThrow({
        where: { id: inv.id },
        include: {
          job: { include: { qualifications: true } },
          employer: true,
        },
      });

      await createNotification(tx, {
        userId: inv.employer.userId,
        type: "JOB_INVITATION",
        title: `Invitation ${payload.status === "ACCEPTED" ? "Accepted" : "Declined"}`,
        message: `${profile.user.fullName} ${payload.status === "ACCEPTED" ? "accepted" : "declined"} your invitation for ${inv.job.title}.`,
        link: "/employer/invitations",
        entityType: "JobInvitation",
        entityId: inv.id,
      });

      return next;
    });

    return formatInvitation(updated);
  },

  async markInvitationRead(userId: string, invitationId: string) {
    const profile = await getJobSeekerOrFail(userId);
    const inv = await prisma.jobInvitation.findFirst({
      where: { id: invitationId, jobSeekerId: profile.id },
    });
    if (!inv) throw new AppError("Invitation not found", 404);

    const updated = await prisma.jobInvitation.update({
      where: { id: inv.id },
      data: { isRead: true },
      include: {
        job: { include: { qualifications: true } },
        employer: true,
      },
    });
    return formatInvitation(updated);
  },

  async markAllInvitationsRead(userId: string) {
    const profile = await getJobSeekerOrFail(userId);
    const result = await prisma.jobInvitation.updateMany({
      where: { jobSeekerId: profile.id, isRead: false },
      data: { isRead: true },
    });
    return { updatedCount: result.count };
  },
};

