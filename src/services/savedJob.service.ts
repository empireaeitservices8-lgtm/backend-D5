import { z } from "zod";
import { prisma } from "../config/database";
import { Prisma, type JobType } from "../generated/prisma/client";
import { AppError } from "../utils/AppError";

const savedJobsQuerySchema = z.object({
  search: z.string().trim().optional(),
  specialty: z.string().trim().optional(),
  jobType: z
    .enum(["FULL_TIME", "PART_TIME", "CONTRACT", "LOCUM"])
    .optional(),
  sort: z
    .enum(["RECENTLY_SAVED", "LATEST", "SALARY_HIGH", "TITLE_ASC"])
    .default("RECENTLY_SAVED"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

async function getJobSeekerId(userId: string): Promise<string> {
  const profile = await prisma.jobSeekerProfile.findUnique({
    where: { userId },
    select: { id: true },
  });

  if (!profile) {
    throw new AppError("Job seeker profile not found", 404);
  }

  return profile.id;
}

export const savedJobService = {
  async getSavedJobIds(userId: string): Promise<string[]> {
    const jobSeekerId = await getJobSeekerId(userId);
    const rows = await prisma.savedJob.findMany({
      where: { jobSeekerId },
      select: { jobId: true },
      orderBy: { savedAt: "desc" },
    });
    return rows.map((row) => row.jobId);
  },

  async listSavedJobs(userId: string, query: unknown) {
    const { search, specialty, jobType, sort, page, limit } =
      savedJobsQuerySchema.parse(query);
    const jobSeekerId = await getJobSeekerId(userId);

    const jobFilter: Prisma.JobWhereInput = {};
    if (specialty) {
      jobFilter.specialty = { contains: specialty };
    }
    if (jobType) {
      jobFilter.jobType = jobType as JobType;
    }
    if (search) {
      jobFilter.OR = [
        { title: { contains: search } },
        { specialty: { contains: search } },
        { city: { contains: search } },
        { state: { contains: search } },
        { employer: { organizationName: { contains: search } } },
      ];
    }

    const where: Prisma.SavedJobWhereInput = {
      jobSeekerId,
      ...(Object.keys(jobFilter).length > 0 ? { job: jobFilter } : {}),
    };

    const orderBy: Prisma.SavedJobOrderByWithRelationInput[] =
      sort === "LATEST"
        ? [{ job: { publishedAt: "desc" } }, { savedAt: "desc" }]
        : sort === "SALARY_HIGH"
          ? [{ job: { salaryMax: "desc" } }, { savedAt: "desc" }]
          : sort === "TITLE_ASC"
            ? [{ job: { title: "asc" } }]
            : [{ savedAt: "desc" }];

    const [rows, total, totalSaved, appliedRows] = await Promise.all([
      prisma.savedJob.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
        include: {
          job: {
            include: {
              employer: {
                select: {
                  id: true,
                  organizationName: true,
                  organizationType: true,
                  logo: true,
                  verificationStatus: true,
                  user: { select: { status: true } },
                },
              },
              skills: { select: { name: true } },
            },
          },
        },
      }),
      prisma.savedJob.count({ where }),
      prisma.savedJob.count({ where: { jobSeekerId } }),
      prisma.jobApplication.findMany({
        where: { jobSeekerId },
        select: { jobId: true },
      }),
    ]);

    const appliedSet = new Set(appliedRows.map((a) => a.jobId));
    const now = Date.now();

    const items = rows.map((row) => {
      const job = row.job;
      const canApply =
        job.status === "PUBLISHED" &&
        job.vacancies > 0 &&
        job.employer.user.status === "ACTIVE" &&
        job.employer.verificationStatus !== "REJECTED" &&
        (job.applicationDeadline === null ||
          job.applicationDeadline.getTime() > now);

      return {
        id: row.id,
        jobId: job.id,
        savedAt: row.savedAt.toISOString(),
        isApplied: appliedSet.has(job.id),
        canApply,
        job: {
          id: job.id,
          employerId: job.employerId,
          title: job.title,
          specialty: job.specialty,
          department: job.department ?? "",
          employerName: job.employer.organizationName,
          employerLogo: job.employer.logo ?? "",
          isVerified: job.employer.verificationStatus === "VERIFIED",
          location: [job.city, job.state, job.country]
            .filter(Boolean)
            .join(", "),
          jobType: job.jobType,
          workMode: job.workMode,
          experienceMin: job.experienceMin,
          experienceMax: job.experienceMax,
          salaryMin:
            job.showSalary && job.salaryMin !== null
              ? Number(job.salaryMin)
              : null,
          salaryMax:
            job.showSalary && job.salaryMax !== null
              ? Number(job.salaryMax)
              : null,
          salaryPeriod: job.salaryPeriod,
          currency: job.currency,
          showSalary: job.showSalary,
          status: job.status,
          isFeatured: job.isFeatured,
          isUrgent: job.isUrgent,
          postedAt: (job.publishedAt ?? job.createdAt).toISOString(),
          applicationDeadline:
            job.applicationDeadline?.toISOString() ?? null,
          skills: job.skills.map((s) => s.name),
          canApply,
        },
      };
    });

    const allSavedIds = await this.getSavedJobIds(userId);
    const alreadyAppliedSavedCount = allSavedIds.filter((id) =>
      appliedSet.has(id)
    ).length;

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      summary: {
        totalSaved,
        alreadyApplied: alreadyAppliedSavedCount,
        notApplied: Math.max(0, totalSaved - alreadyAppliedSavedCount),
      },
    };
  },

  async saveJob(userId: string, jobId: string) {
    const jobSeekerId = await getJobSeekerId(userId);

    const job = await prisma.job.findUnique({
      where: { id: jobId },
      select: { id: true, status: true },
    });

    if (
      !job ||
      ["ARCHIVED", "DRAFT", "PENDING_APPROVAL", "REJECTED"].includes(job.status)
    ) {
      throw new AppError("Job not found or unavailable", 404);
    }

    try {
      const saved = await prisma.savedJob.create({
        data: {
          jobId,
          jobSeekerId,
        },
      });
      return {
        id: saved.id,
        jobId: saved.jobId,
        savedAt: saved.savedAt.toISOString(),
      };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const existing = await prisma.savedJob.findUnique({
          where: { jobId_jobSeekerId: { jobId, jobSeekerId } },
        });
        if (existing) {
          return {
            id: existing.id,
            jobId: existing.jobId,
            savedAt: existing.savedAt.toISOString(),
          };
        }
      }
      throw error;
    }
  },

  async removeSavedJob(userId: string, jobId: string) {
    const jobSeekerId = await getJobSeekerId(userId);

    await prisma.savedJob.deleteMany({
      where: {
        jobId,
        jobSeekerId,
      },
    });
  },
};

