import { z } from "zod";
import { prisma } from "../config/database";
import { env } from "../config/env";
import { Prisma } from "../generated/prisma/client";
import { AppError } from "../utils/AppError";
import { entitlementService } from "./entitlement.service";
import { createNotification } from "./notification.service";
import { reviewService } from "./review.service";

const talentSortEnum = z.enum([
  "VERIFIED_FIRST",
  "HIGHEST_RATED",
  "EXPERIENCE_DESC",
  "EXPERIENCE_ASC",
  "RECENT",
]);

const talentSearchCriteriaSchema = z.object({
  search: z.string().trim().max(150).optional(),
  specialty: z.string().trim().max(150).optional(),
  location: z.string().trim().max(150).optional(),
  qualification: z.string().trim().max(150).optional(),
  skill: z.string().trim().max(150).optional(),
  availability: z.string().trim().max(100).optional(),
  minExperience: z.coerce.number().int().min(0).max(70).optional(),
  maxExperience: z.coerce.number().int().min(0).max(70).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  verifiedOnly: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .optional()
    .transform((v) => v === true || v === "true"),
  openToWorkOnly: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .optional()
    .transform((v) => v === true || v === "true"),
  sort: talentSortEnum.optional().default("VERIFIED_FIRST"),
});

const talentSearchQuerySchema = talentSearchCriteriaSchema.extend({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

const createSavedSearchSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Saved search name must be at least 2 characters")
    .max(150, "Saved search name must not exceed 150 characters"),
  criteria: talentSearchCriteriaSchema,
});

const updateSavedSearchSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Saved search name must be at least 2 characters")
      .max(150, "Saved search name must not exceed 150 characters")
      .optional(),
    criteria: talentSearchCriteriaSchema.optional(),
  })
  .refine((v) => v.name !== undefined || v.criteria !== undefined, {
    message: "Provide name or criteria to update",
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
    include: { user: { select: { fullName: true, status: true } } },
  });
  if (!employer) throw new AppError("Employer profile not found", 404);
  return employer;
}

const eligibleTalentBaseConditions: Prisma.JobSeekerProfileWhereInput[] = [
  { visibleToEmployers: true },
  { verificationStatus: "VERIFIED" },
  { user: { status: "ACTIVE", role: "JOB_SEEKER" } },
];

function buildTalentPortfolioSubscriptionFilter(now = new Date()): Prisma.SubscriptionWhereInput {
  return {
    status: "ACTIVE",
    revokedAt: null,
    startsAt: { lte: now },
    endsAt: { gt: now },
    portfolioAccessSnapshot: true,
    ...(env.NODE_ENV === "production" ? { isTestSubscription: false } : {}),
  };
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
      maxExperience,
      minRating,
      verifiedOnly,
      openToWorkOnly,
      sort,
      page,
      limit,
    } = talentSearchQuerySchema.parse(query);

    const conditions: Prisma.JobSeekerProfileWhereInput[] = [
      ...eligibleTalentBaseConditions,
    ];

    if (verifiedOnly) conditions.push({ verificationStatus: "VERIFIED" });
    if (openToWorkOnly) conditions.push({ openToWork: true });
    if (specialty) conditions.push({ specialty: { contains: specialty } });
    if (availability) conditions.push({ availability: { contains: availability } });
    if (minExperience !== undefined || maxExperience !== undefined) {
      conditions.push({
        experienceYears: {
          ...(minExperience !== undefined ? { gte: minExperience } : {}),
          ...(maxExperience !== undefined ? { lte: maxExperience } : {}),
        },
      });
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
          { education: { some: { degree: { contains: search } } } },
        ],
      });
    }

    const orderBy: Prisma.JobSeekerProfileOrderByWithRelationInput[] =
      sort === "EXPERIENCE_ASC"
        ? [{ experienceYears: "asc" }, { updatedAt: "desc" }]
        : sort === "RECENT"
          ? [{ updatedAt: "desc" }]
          : sort === "EXPERIENCE_DESC"
            ? [{ experienceYears: "desc" }, { updatedAt: "desc" }]
            : [{ verificationStatus: "desc" }, { experienceYears: "desc" }];

    const now = new Date();
    const portfolioFilter = buildTalentPortfolioSubscriptionFilter(now);
    const where: Prisma.JobSeekerProfileWhereInput = { AND: conditions };

    const [allRows, savedRows] = await Promise.all([
      prisma.jobSeekerProfile.findMany({
        where,
        orderBy,
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              phone: true,
              subscriptions: {
                where: portfolioFilter,
                take: 1,
                select: { id: true },
              },
            },
          },
          education: { orderBy: { graduationYear: "desc" } },
          skills: true,
        },
      }),
      prisma.savedCandidate.findMany({
        where: { employerId: employer.id },
        select: { jobSeekerId: true },
      }),
    ]);

    const ratingMap = await reviewService.getAggregatesForProfiles(
      allRows.map((p) => p.id)
    );
    const savedSet = new Set(savedRows.map((s) => s.jobSeekerId));

    let formatted = allRows.map((p) => {
      const agg = ratingMap.get(p.id);
      return {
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
        hasPublicPortfolio: p.user.subscriptions.length > 0,
        rating: agg?.averageRating ?? 0,
        reviewCount: agg?.reviewCount ?? 0,
        skills: p.skills.map((s) => s.name),
        summary: p.professionalSummary ?? "",
        isSaved: savedSet.has(p.id),
      };
    });

    if (minRating !== undefined && minRating > 0) {
      formatted = formatted.filter(
        (cand) => cand.reviewCount > 0 && cand.rating >= minRating
      );
    }

    if (sort === "HIGHEST_RATED") {
      formatted.sort((a, b) => {
        const sA = a.reviewCount > 0 ? a.rating : -1;
        const sB = b.reviewCount > 0 ? b.rating : -1;
        return sB - sA || b.reviewCount - a.reviewCount || b.experienceYears - a.experienceYears;
      });
    }

    const total = formatted.length;
    const totalPages = Math.ceil(total / limit);
    const items = formatted.slice((page - 1) * limit, page * limit);

    return {
      items,
      total,
      page,
      limit,
      totalPages,
      ratingFilterSupported: true,
    };
  },

  async getTalentProfile(userId: string, jobSeekerId: string) {
    const employer = await getEmployerOrFail(userId);
    await entitlementService.assertCapability(
      prisma,
      userId,
      "talentSearchAccess",
      "EMPLOYER"
    );

    const now = new Date();
    const portfolioFilter = buildTalentPortfolioSubscriptionFilter(now);

    const [profile, savedRow, reviewData] = await Promise.all([
      prisma.jobSeekerProfile.findFirst({
        where: {
          AND: [{ id: jobSeekerId }, ...eligibleTalentBaseConditions],
        },
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              phone: true,
              subscriptions: {
                where: portfolioFilter,
                take: 1,
                select: { id: true },
              },
            },
          },
          education: { orderBy: { graduationYear: "desc" } },
          workExperience: { orderBy: { startDate: "desc" } },
          certifications: true,
          languages: true,
          skills: true,
          credentials: {
            where: { status: "VERIFIED" },
            select: {
              id: true,
              type: true,
              title: true,
              issuingAuthority: true,
              registrationNumber: true,
              verifiedAt: true,
            },
          },
        },
      }),
      prisma.savedCandidate.findUnique({
        where: {
          employerId_jobSeekerId: {
            employerId: employer.id,
            jobSeekerId,
          },
        },
        select: { id: true },
      }),
      reviewService.getPublicProfileReviews(jobSeekerId),
    ]);

    if (!profile) {
      throw new AppError("Candidate profile not found or unavailable", 404);
    }

    return {
      id: profile.id,
      userId: profile.userId,
      fullName: profile.user.fullName,
      email: profile.showContactDetails ? profile.user.email : undefined,
      phone: profile.showContactDetails
        ? (profile.user.phone ?? undefined)
        : undefined,
      profileImage: profile.profileImage ?? "",
      designation: profile.designation ?? "Healthcare Professional",
      specialty: profile.specialty ?? "General",
      qualification:
        profile.education.map((e) => e.degree).join(", ") ||
        "Healthcare Qualification",
      experienceYears: profile.experienceYears,
      location: [profile.city, profile.state, profile.country]
        .filter(Boolean)
        .join(", "),
      preferredLocation: profile.preferredLocation ?? "",
      preferredJobType: profile.preferredJobType ?? "",
      availability: profile.availability ?? "",
      openToWork: profile.openToWork,
      willingToRelocate: profile.willingToRelocate,
      isVerified: profile.verificationStatus === "VERIFIED",
      hasPublicPortfolio: profile.user.subscriptions.length > 0,
      rating: reviewData.averageRating,
      reviewCount: reviewData.reviewCount,
      ratingDistribution: reviewData.distribution,
      isSaved: Boolean(savedRow),
      summary: profile.professionalSummary ?? "",
      skills: profile.skills.map((s) => s.name),
      languages: profile.languages.map((l) => l.language),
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
      verifiedCredentials: profile.credentials,
    };
  },

  async listSavedSearches(userId: string) {
    const employer = await getEmployerOrFail(userId);
    await entitlementService.assertCapability(
      prisma,
      userId,
      "talentSearchAccess",
      "EMPLOYER"
    );

    const rows = await prisma.savedTalentSearch.findMany({
      where: { employerId: employer.id },
      orderBy: { updatedAt: "desc" },
    });

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      criteria: r.criteria as Record<string, unknown>,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
  },

  async createSavedSearch(userId: string, body: unknown) {
    const employer = await getEmployerOrFail(userId);
    await entitlementService.assertCapability(
      prisma,
      userId,
      "talentSearchAccess",
      "EMPLOYER"
    );
    const payload = createSavedSearchSchema.parse(body);

    const count = await prisma.savedTalentSearch.count({
      where: { employerId: employer.id },
    });
    if (count >= 50) {
      throw new AppError("Maximum limit of 50 saved searches reached", 400);
    }

    const created = await prisma.savedTalentSearch.create({
      data: {
        employerId: employer.id,
        name: payload.name,
        criteria: payload.criteria as Prisma.InputJsonValue,
      },
    });

    return {
      id: created.id,
      name: created.name,
      criteria: created.criteria as Record<string, unknown>,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    };
  },

  async updateSavedSearch(userId: string, searchId: string, body: unknown) {
    const employer = await getEmployerOrFail(userId);
    await entitlementService.assertCapability(
      prisma,
      userId,
      "talentSearchAccess",
      "EMPLOYER"
    );
    const payload = updateSavedSearchSchema.parse(body);

    const existing = await prisma.savedTalentSearch.findFirst({
      where: { id: searchId, employerId: employer.id },
    });
    if (!existing) {
      throw new AppError("Saved search not found", 404);
    }

    const updated = await prisma.savedTalentSearch.update({
      where: { id: existing.id },
      data: {
        ...(payload.name !== undefined ? { name: payload.name } : {}),
        ...(payload.criteria !== undefined
          ? { criteria: payload.criteria as Prisma.InputJsonValue }
          : {}),
      },
    });

    return {
      id: updated.id,
      name: updated.name,
      criteria: updated.criteria as Record<string, unknown>,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  },

  async deleteSavedSearch(userId: string, searchId: string) {
    const employer = await getEmployerOrFail(userId);
    await entitlementService.assertCapability(
      prisma,
      userId,
      "talentSearchAccess",
      "EMPLOYER"
    );

    const deleted = await prisma.savedTalentSearch.deleteMany({
      where: { id: searchId, employerId: employer.id },
    });
    if (deleted.count === 0) {
      throw new AppError("Saved search not found", 404);
    }
  },

  async executeSavedSearch(userId: string, searchId: string, query: unknown) {
    const employer = await getEmployerOrFail(userId);
    await entitlementService.assertCapability(
      prisma,
      userId,
      "talentSearchAccess",
      "EMPLOYER"
    );

    const saved = await prisma.savedTalentSearch.findFirst({
      where: { id: searchId, employerId: employer.id },
    });
    if (!saved) {
      throw new AppError("Saved search not found", 404);
    }

    const savedCriteria =
      saved.criteria && typeof saved.criteria === "object"
        ? (saved.criteria as Record<string, unknown>)
        : {};
    const overrideObj =
      query && typeof query === "object" ? (query as Record<string, unknown>) : {};

    return this.searchTalent(userId, {
      ...savedCriteria,
      ...(overrideObj.page !== undefined ? { page: overrideObj.page } : {}),
      ...(overrideObj.limit !== undefined ? { limit: overrideObj.limit } : {}),
    });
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
        AND: [{ id: jobSeekerId }, ...eligibleTalentBaseConditions],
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
    if (
      employer.user.status !== "ACTIVE" ||
      employer.verificationStatus !== "VERIFIED"
    ) {
      throw new AppError(
        "Your organization must be verified and active before inviting candidates.",
        403
      );
    }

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
          AND: [{ id: payload.jobSeekerId }, ...eligibleTalentBaseConditions],
        },
        select: { id: true, userId: true },
      });
      if (!candidate) {
        throw new AppError("Candidate not found or unavailable", 404);
      }

      const existingApplication = await tx.jobApplication.findUnique({
        where: {
          jobId_jobSeekerId: {
            jobId: job.id,
            jobSeekerId: candidate.id,
          },
        },
        select: { id: true },
      });
      if (existingApplication) {
        throw new AppError(
          "Candidate has already applied for this job.",
          409
        );
      }

      const existingActiveInvite = await tx.jobInvitation.findFirst({
        where: {
          jobId: job.id,
          jobSeekerId: candidate.id,
          OR: [
            { status: "PENDING", expiresAt: { gt: new Date() } },
            { status: "ACCEPTED" },
          ],
        },
      });
      if (existingActiveInvite) {
        throw new AppError(
          "An active or accepted invitation already exists for this job",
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

    const [rows, total, unreadCount, existingApps] = await Promise.all([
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
      prisma.jobApplication.findMany({
        where: { jobSeekerId: profile.id },
        select: { jobId: true },
      }),
    ]);

    const appliedJobIds = new Set(existingApps.map((a) => a.jobId));

    return {
      invitations: rows.map((inv) => ({
        ...formatInvitation(inv),
        hasApplied: appliedJobIds.has(inv.jobId),
      })),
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
    const applied = await prisma.jobApplication.findUnique({
      where: {
        jobId_jobSeekerId: { jobId: inv.jobId, jobSeekerId: profile.id },
      },
      select: { id: true },
    });
    return {
      ...formatInvitation(inv),
      hasApplied: Boolean(applied),
    };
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

