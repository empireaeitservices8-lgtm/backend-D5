
import { prisma } from "../config/database";

import { Prisma } from "../generated/prisma/client";

import type {
  JobApprovalType,
  JobStatus,
} from "../generated/prisma/client";

import { entitlementService } from "../services/entitlement.service";

import type {
  CreateJobInput,
  UpdateJobInput,
  EmployerJobFilters,
  JobSortOption,
  EmployerJobStatistics,
} from "../types/job.types";

import { AppError } from "../utils/AppError";

// ==========================================
// JOB RELATIONSHIPS
// ==========================================

export const jobInclude = {
  employer: {
    select: {
      id: true,
      userId: true,
      organizationName: true,
      organizationType: true,
      logo: true,
      description: true,
      website: true,
      city: true,
      state: true,
      country: true,
      verificationStatus: true,

      user: {
        select: {
          isVerified: true,
          status: true,
        },
      },
    },
  },

  responsibilities: {
    orderBy: {
      sortOrder: "asc",
    },
  },

  qualifications: {
    orderBy: {
      sortOrder: "asc",
    },
  },

  certifications: {
    orderBy: {
      createdAt: "asc",
    },
  },

  skills: {
    orderBy: {
      createdAt: "asc",
    },
  },

  benefits: {
    orderBy: {
      sortOrder: "asc",
    },
  },
} satisfies Prisma.JobInclude;

// ==========================================
// JOB RESPONSE TYPE
// ==========================================

export type JobWithRelations =
  Prisma.JobGetPayload<{
    include: typeof jobInclude;
  }>;

// ==========================================
// TRANSACTION CONFIGURATION
// ==========================================

const transactionOptions = {
  maxWait: 10000,
  timeout: 30000,
};

// ==========================================
// HELPER FUNCTIONS
// ==========================================

const toDate = (
  value: string | null | undefined
): Date | null | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    return null;
  }

  return new Date(value);
};

const toDecimal = (
  value: number | null | undefined
): Prisma.Decimal | null | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    return null;
  }

  return new Prisma.Decimal(value);
};

const normalizeText = (value: string) =>
  value.trim().replace(/\s+/g, " ");

// ==========================================
// JOB SORTING
// ==========================================

const getJobOrderBy = (
  sort: JobSortOption
): Prisma.JobOrderByWithRelationInput[] => {
  switch (sort) {
    case "OLDEST":
      return [
        { createdAt: "asc" },
        { id: "asc" },
      ];

    case "SALARY_HIGH":
      return [
        { salaryMax: "desc" },
        { salaryMin: "desc" },
        { id: "asc" },
      ];

    case "SALARY_LOW":
      return [
        {
          salaryMin: {
            sort: "asc",
            nulls: "last",
          },
        },
        { id: "asc" },
      ];

    case "TITLE_ASC":
      return [
        { title: "asc" },
        { id: "asc" },
      ];

    case "LATEST":
    default:
      return [
        { createdAt: "desc" },
        { id: "desc" },
      ];
  }
};

// ==========================================
// EMPLOYER JOB FILTERS
// ==========================================

const buildEmployerJobWhere = (
  employerId: string,
  filters: EmployerJobFilters
): Prisma.JobWhereInput => {
  const where: Prisma.JobWhereInput = {
    employerId,
  };

  if (filters.search) {
    where.OR = [
      {
        title: {
          contains: filters.search,
        },
      },
      {
        specialty: {
          contains: filters.search,
        },
      },
      {
        department: {
          contains: filters.search,
        },
      },
      {
        description: {
          contains: filters.search,
        },
      },
      {
        city: {
          contains: filters.search,
        },
      },
    ];
  }

  if (filters.status) {
    where.status = filters.status;
  }

  if (filters.specialty) {
    where.specialty = {
      contains: filters.specialty,
    };
  }

  if (filters.jobType) {
    where.jobType = filters.jobType;
  }

  if (filters.workMode) {
    where.workMode = filters.workMode;
  }

  if (filters.state) {
    where.state = {
      contains: filters.state,
    };
  }

  if (filters.city) {
    where.city = {
      contains: filters.city,
    };
  }

  if (filters.isUrgent !== undefined) {
    where.isUrgent = filters.isUrgent;
  }

  return where;
};

// ==========================================
// JOB REPOSITORY
// ==========================================

export const jobRepository = {
  // ========================================
  // 1. FIND EMPLOYER PROFILE
  // ========================================

  async findEmployerByUserId(userId: string) {
    return prisma.employerProfile.findUnique({
      where: {
        userId,
      },

      select: {
        id: true,
        userId: true,
        organizationName: true,
        organizationType: true,
        verificationStatus: true,

        user: {
          select: {
            status: true,
            isVerified: true,
            role: true,
          },
        },
      },
    });
  },

  // ========================================
  // 2. CREATE JOB
  // ========================================

  async create(
    employerId: string,
    input: CreateJobInput
  ): Promise<JobWithRelations> {
    return prisma.job.create({
      data: {
        employer: {
          connect: {
            id: employerId,
          },
        },

        title: normalizeText(input.title),
        specialty: normalizeText(input.specialty),

        department: input.department ?? null,

        description: input.description.trim(),

        jobType: input.jobType,
        workMode: input.workMode ?? "ON_SITE",

        country: input.country ?? "India",
        state: normalizeText(input.state),
        city: normalizeText(input.city),
        address: input.address ?? null,

        experienceMin: input.experienceMin ?? 0,
        experienceMax: input.experienceMax ?? null,

        salaryMin: toDecimal(input.salaryMin) ?? null,
        salaryMax: toDecimal(input.salaryMax) ?? null,

        salaryPeriod: input.salaryPeriod ?? "MONTHLY",
        currency: input.currency ?? "INR",
        showSalary: input.showSalary ?? true,

        vacancies: input.vacancies ?? 1,

        status: "DRAFT",

        isFeatured: false,
        isUrgent: input.isUrgent ?? false,

        applicationDeadline:
          toDate(input.applicationDeadline) ?? null,

        responsibilities: {
          create: (input.responsibilities ?? []).map(
            (item, index) => ({
              description: item.description.trim(),
              sortOrder: index,
            })
          ),
        },

        qualifications: {
          create: (input.qualifications ?? []).map(
            (item, index) => ({
              qualification: normalizeText(
                item.qualification
              ),
              isRequired: item.isRequired ?? true,
              sortOrder: index,
            })
          ),
        },

        certifications: {
          create: (input.certifications ?? []).map(
            (item) => ({
              name: normalizeText(item.name),
              isRequired: item.isRequired ?? true,
            })
          ),
        },

        skills: {
          create: (input.skills ?? []).map(
            (item) => ({
              name: normalizeText(item.name),
              isRequired: item.isRequired ?? true,
            })
          ),
        },

        benefits: {
          create: (input.benefits ?? []).map(
            (item, index) => ({
              description: item.description.trim(),
              sortOrder: index,
            })
          ),
        },
      },

      include: jobInclude,
    });
  },

  // ========================================
  // 3. FIND JOB BY ID
  // ========================================

  async findById(
    jobId: string
  ): Promise<JobWithRelations | null> {
    return prisma.job.findUnique({
      where: {
        id: jobId,
      },

      include: jobInclude,
    });
  },

  // ========================================
  // 4. FIND EMPLOYER'S OWN JOB
  // ========================================

  async findOwnedJob(
    employerId: string,
    jobId: string
  ): Promise<JobWithRelations | null> {
    return prisma.job.findFirst({
      where: {
        id: jobId,
        employerId,
      },

      include: jobInclude,
    });
  },

  // ========================================
  // 5. GET ALL EMPLOYER JOBS
  // ========================================

  async findEmployerJobs(
    employerId: string,
    filters: EmployerJobFilters
  ) {
    const where = buildEmployerJobWhere(
      employerId,
      filters
    );

    const skip =
      (filters.page - 1) * filters.limit;

    const [jobs, total] = await prisma.$transaction([
      prisma.job.findMany({
        where,

        include: jobInclude,

        orderBy: getJobOrderBy(filters.sort),

        skip,
        take: filters.limit,
      }),

      prisma.job.count({
        where,
      }),
    ]);

    const totalPages = Math.ceil(
      total / filters.limit
    );

    return {
      jobs,
      total,
      page: filters.page,
      limit: filters.limit,
      totalPages,

      hasNextPage:
        filters.page < totalPages,

      hasPreviousPage:
        filters.page > 1,
    };
  },

  // ========================================
  // 6. UPDATE JOB
  // ========================================

  async update(
    employerId: string,
    jobId: string,
    input: UpdateJobInput,
    lifecycleOverrides?: {
      status?: JobStatus;
      approvalType?: JobApprovalType | null;
      submittedAt?: Date | null;
      rejectionReason?: string | null;
    },
    afterUpdateTx?: (
      tx: Prisma.TransactionClient,
      updated: JobWithRelations
    ) => Promise<void>
  ): Promise<JobWithRelations> {
    return prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM jobs WHERE id = ${jobId} FOR UPDATE`;
        const existingJob = await tx.job.findFirst({
          where: {
            id: jobId,
            employerId,
          },
        });

        if (!existingJob) {
          throw new AppError(
            "Job not found",
            404
          );
        }

        const editableStatuses: JobStatus[] = [
          "DRAFT",
          "REJECTED",
          "PUBLISHED",
          "PAUSED",
        ];

        if (
          !editableStatuses.includes(existingJob.status)
        ) {
          throw new AppError(
            "This job cannot be edited in its current status",
            409
          );
        }

        // Validate the merged experience range.

        const experienceMin =
          input.experienceMin ??
          existingJob.experienceMin;

        const experienceMax =
          input.experienceMax !== undefined
            ? input.experienceMax
            : existingJob.experienceMax;

        if (
          experienceMax !== null &&
          experienceMax < experienceMin
        ) {
          throw new AppError(
            "Maximum experience cannot be less than minimum experience",
            400
          );
        }

        // Validate the merged salary range.

        const salaryMin =
          input.salaryMin !== undefined
            ? toDecimal(input.salaryMin)
            : existingJob.salaryMin;

        const salaryMax =
          input.salaryMax !== undefined
            ? toDecimal(input.salaryMax)
            : existingJob.salaryMax;

        if (
          salaryMin != null &&
          salaryMax != null &&
          salaryMax.lessThan(salaryMin)
        ) {
          throw new AppError(
            "Maximum salary cannot be less than minimum salary",
            400
          );
        }

        const deadline =
          input.applicationDeadline !== undefined
            ? toDate(input.applicationDeadline)
            : existingJob.applicationDeadline;

        if (
          existingJob.status === "PUBLISHED" &&
          deadline &&
          deadline.getTime() <= Date.now()
        ) {
          throw new AppError(
            "A published job must have a future deadline or no deadline",
            400
          );
        }

        const data: Prisma.JobUpdateInput = {};
        if (lifecycleOverrides?.status !== undefined) {
          data.status = lifecycleOverrides.status;
        }
        if (lifecycleOverrides?.approvalType !== undefined) {
          data.approvalType = lifecycleOverrides.approvalType;
        }
        if (lifecycleOverrides?.submittedAt !== undefined) {
          data.submittedAt = lifecycleOverrides.submittedAt;
        }
        if (lifecycleOverrides?.rejectionReason !== undefined) {
          data.rejectionReason = lifecycleOverrides.rejectionReason;
        }

        // Basic job information

        if (input.title !== undefined) {
          data.title = normalizeText(input.title);
        }

        if (input.specialty !== undefined) {
          data.specialty = normalizeText(
            input.specialty
          );
        }

        if (input.department !== undefined) {
          data.department = input.department;
        }

        if (input.description !== undefined) {
          data.description = input.description.trim();
        }

        if (input.jobType !== undefined) {
          data.jobType = input.jobType;
        }

        if (input.workMode !== undefined) {
          data.workMode = input.workMode;
        }

        // Location information

        if (input.country !== undefined) {
          data.country = input.country;
        }

        if (input.state !== undefined) {
          data.state = normalizeText(input.state);
        }

        if (input.city !== undefined) {
          data.city = normalizeText(input.city);
        }

        if (input.address !== undefined) {
          data.address = input.address;
        }

        // Experience information

        if (input.experienceMin !== undefined) {
          data.experienceMin = input.experienceMin;
        }

        if (input.experienceMax !== undefined) {
          data.experienceMax = input.experienceMax;
        }

        // Salary information

        if (input.salaryMin !== undefined) {
          data.salaryMin = toDecimal(input.salaryMin);
        }

        if (input.salaryMax !== undefined) {
          data.salaryMax = toDecimal(input.salaryMax);
        }

        if (input.salaryPeriod !== undefined) {
          data.salaryPeriod = input.salaryPeriod;
        }

        if (input.currency !== undefined) {
          data.currency = input.currency;
        }

        if (input.showSalary !== undefined) {
          data.showSalary = input.showSalary;
        }

        // Vacancy information

        if (input.vacancies !== undefined) {
          data.vacancies = input.vacancies;
        }

        if (input.isUrgent !== undefined) {
          data.isUrgent = input.isUrgent;
        }

        if (
          input.applicationDeadline !== undefined
        ) {
          data.applicationDeadline = toDate(
            input.applicationDeadline
          );
        }

        // Responsibilities

        if (input.responsibilities !== undefined) {
          data.responsibilities = {
            deleteMany: {},

            create: input.responsibilities.map(
              (item, index) => ({
                description: item.description.trim(),
                sortOrder: index,
              })
            ),
          };
        }

        // Qualifications

        if (input.qualifications !== undefined) {
          data.qualifications = {
            deleteMany: {},

            create: input.qualifications.map(
              (item, index) => ({
                qualification: normalizeText(
                  item.qualification
                ),
                isRequired: item.isRequired ?? true,
                sortOrder: index,
              })
            ),
          };
        }

        // Certifications

        if (input.certifications !== undefined) {
          data.certifications = {
            deleteMany: {},

            create: input.certifications.map(
              (item) => ({
                name: normalizeText(item.name),
                isRequired: item.isRequired ?? true,
              })
            ),
          };
        }

        // Skills

        if (input.skills !== undefined) {
          data.skills = {
            deleteMany: {},

            create: input.skills.map(
              (item) => ({
                name: normalizeText(item.name),
                isRequired: item.isRequired ?? true,
              })
            ),
          };
        }

        // Benefits

        if (input.benefits !== undefined) {
          data.benefits = {
            deleteMany: {},

            create: input.benefits.map(
              (item, index) => ({
                description: item.description.trim(),
                sortOrder: index,
              })
            ),
          };
        }

        // Update only if ownership and version match.

        try {
          const updated = await tx.job.update({
            where: {
              id: jobId,
              employerId,
              status: existingJob.status,
              updatedAt: existingJob.updatedAt,
            },

            data: {
              ...data,
              updatedAt: new Date(),
            },

            include: jobInclude,
          });
          if (afterUpdateTx) {
            await afterUpdateTx(tx, updated);
          }
          return updated;
        } catch (error) {
          if (
            error instanceof
              Prisma.PrismaClientKnownRequestError &&
            error.code === "P2025"
          ) {
            throw new AppError(
              "Job changed during the update. Refresh and try again.",
              409
            );
          }

          throw error;
        }
      },

      transactionOptions
    );
  },

  // ========================================
  // 7. UPDATE JOB STATUS
  // ========================================

  async updateStatus(
    employerId: string,
    jobId: string,
    expectedStatus: JobStatus,
    nextStatus: JobStatus,
    expectedUpdatedAt: Date,
    db: Prisma.TransactionClient | typeof prisma = prisma
  ): Promise<JobWithRelations> {
    const now = new Date();

    const data: Prisma.JobUpdateInput = {
      status: nextStatus,
      updatedAt: now,
    };

    if (nextStatus === "PUBLISHED") {
      if (expectedStatus === "DRAFT") {
        data.publishedAt = now;
      }

      data.closedAt = null;
    }

    if (
      nextStatus === "CLOSED" ||
      nextStatus === "EXPIRED"
    ) {
      data.closedAt = now;
    }

    if (nextStatus === "ARCHIVED") {
      data.archivedAt = now;
    }

    try {
      return await db.job.update({
        where: {
          id: jobId,
          employerId,
          status: expectedStatus,
          updatedAt: expectedUpdatedAt,
        },

        data,

        include: jobInclude,
      });
    } catch (error) {
      if (
        error instanceof
          Prisma.PrismaClientKnownRequestError &&
        error.code === "P2025"
      ) {
        throw new AppError(
          "Job status or details have changed. Refresh and try again.",
          409
        );
      }

      throw error;
    }
  },

  // ========================================
  // 8. DELETE DRAFT JOB
  // ========================================

  async deleteDraft(
    employerId: string,
    jobId: string
  ) {
    const existing = await prisma.job.findFirst({
      where: { id: jobId, employerId },
      select: {
        id: true,
        status: true,
        publishedAt: true,
        _count: {
          select: {
            quotaReservations: true,
            moderationLogs: true,
          },
        },
      },
    });

    if (!existing) {
      throw new AppError("Job not found", 404);
    }

    if (existing.status !== "DRAFT" || existing.publishedAt !== null) {
      throw new AppError(
        "Only unpublished draft jobs can be deleted",
        409
      );
    }

    if (
      existing._count.quotaReservations > 0 ||
      existing._count.moderationLogs > 0
    ) {
      throw new AppError(
        "Jobs with submission or moderation history cannot be deleted; archive the job instead.",
        409
      );
    }

    const result = await prisma.job.deleteMany({
      where: {
        id: jobId,
        employerId,
        status: "DRAFT",
        publishedAt: null,
      },
    });

    if (result.count === 0) {
      throw new AppError(
        "Only unpublished draft jobs can be deleted",
        409
      );
    }

    return {
      id: jobId,
      deleted: true,
    };
  },

  // ========================================
  // 9. EMPLOYER JOB STATISTICS
  // ========================================

  async getEmployerStatistics(
    employerId: string
  ): Promise<EmployerJobStatistics> {
    const [statusCounts, urgentJobs] =
      await prisma.$transaction([
        prisma.job.groupBy({
          by: ["status"],

          where: {
            employerId,
          },

          _count: {
            _all: true,
          },
        }),

        prisma.job.count({
          where: {
            employerId,
            isUrgent: true,
            status: "PUBLISHED",

            OR: [
              {
                applicationDeadline: null,
              },
              {
                applicationDeadline: {
                  gt: new Date(),
                },
              },
            ],
          },
        }),
      ]);

    const counts: Record<JobStatus, number> = {
      DRAFT: 0,
      PENDING_APPROVAL: 0,
      REJECTED: 0,
      PUBLISHED: 0,
      PAUSED: 0,
      CLOSED: 0,
      EXPIRED: 0,
      ARCHIVED: 0,
    };

    for (const item of statusCounts) {
      counts[item.status] = item._count._all;
    }

    const totalJobs = Object.values(counts).reduce(
      (total, count) => total + count,
      0
    );

    return {
      totalJobs,

      draftJobs: counts.DRAFT,
      pendingApprovalJobs: counts.PENDING_APPROVAL,
      rejectedJobs: counts.REJECTED,
      publishedJobs: counts.PUBLISHED,
      pausedJobs: counts.PAUSED,
      closedJobs: counts.CLOSED,
      expiredJobs: counts.EXPIRED,
      archivedJobs: counts.ARCHIVED,

      urgentJobs,
    };
  },

  // ========================================
  // 10. EXPIRE OUTDATED JOBS
  // ========================================

  async expireOutdatedJobs() {
    const now = new Date();

    const expiredPublished = await prisma.job.updateMany({
      where: {
        status: "PUBLISHED",

        applicationDeadline: {
          lte: now,
        },
      },

      data: {
        status: "EXPIRED",
        closedAt: now,
        updatedAt: now,
      },
    });

    // Also release reserved quotas for expired PENDING_APPROVAL jobs
    const expiredPending = await prisma.job.findMany({
      where: {
        status: "PENDING_APPROVAL",
        applicationDeadline: { lte: now },
      },
      select: { id: true },
    });

    let expiredPendingCount = 0;
    for (const pending of expiredPending) {
      await prisma.$transaction(async (tx) => {
        const res = await tx.job.updateMany({
          where: { id: pending.id, status: "PENDING_APPROVAL" },
          data: { status: "EXPIRED", closedAt: now, updatedAt: now },
        });
        if (res.count === 1) {
          await entitlementService.releasePendingReservationIfExists(
            tx,
            pending.id
          );
          expiredPendingCount += 1;
        }
      });
    }

    return {
      expiredJobs: expiredPublished.count + expiredPendingCount,
    };
  },
};
