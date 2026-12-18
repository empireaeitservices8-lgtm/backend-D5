
import { jobRepository } from "../repositories/job.repository";

import type {
  JobWithRelations,
} from "../repositories/job.repository";

import {
  createJobSchema,
  updateJobSchema,
  employerJobFilterSchema,
  jobIdSchema,
} from "../validators/job.validator";

import type {
  JobStatus,
} from "../generated/prisma/client";

import type {
  JobStatusAction,
} from "../types/job.types";

import { AppError } from "../utils/AppError";
import { prisma } from "../config/database";
import { entitlementService } from "./entitlement.service";

// ==========================================
// HELPER: FORMAT DATE
// ==========================================

const formatDate = (
  value: Date | null
): string | null => {
  return value
    ? value.toISOString()
    : null;
};

// ==========================================
// HELPER: FORMAT EXPERIENCE
// ==========================================

const formatExperience = (
  min: number,
  max: number | null
): string => {
  if (min === 0 && max === 0) {
    return "Fresher";
  }

  if (min === 0 && max === null) {
    return "Any experience";
  }

  if (max === null) {
    return `${min}+ years`;
  }

  if (min === max) {
    return `${min} ${min === 1 ? "year" : "years"}`;
  }

  return `${min}-${max} years`;
};

// ==========================================
// HELPER: FORMAT LOCATION
// ==========================================

const formatLocation = (
  city: string,
  state: string,
  country: string
): string => {
  return [city, state, country]
    .filter(Boolean)
    .join(", ");
};

// ==========================================
// HELPER: CHECK JOB EXPIRY
// ==========================================

const isDeadlinePassed = (
  deadline: Date | null
): boolean => {
  return (
    deadline !== null &&
    deadline.getTime() <= Date.now()
  );
};

// ==========================================
// HELPER: GET EFFECTIVE JOB STATUS
// ==========================================

const getEffectiveStatus = (
  job: JobWithRelations
): JobStatus => {
  if (
    job.status === "PUBLISHED" &&
    isDeadlinePassed(job.applicationDeadline)
  ) {
    return "EXPIRED";
  }

  return job.status;
};

// ==========================================
// FORMAT EMPLOYER JOB RESPONSE
// ==========================================

const formatJob = (
  job: JobWithRelations
) => {
  const effectiveStatus =
    getEffectiveStatus(job);

  return {
    id: job.id,

    employerId: job.employerId,

    // Basic information

    title: job.title,

    specialty: job.specialty,

    department: job.department ?? "",

    description: job.description,

    // Employment details

    jobType: job.jobType,

    workMode: job.workMode,

    // Location

    country: job.country,

    state: job.state,

    city: job.city,

    address: job.address ?? "",

    location: formatLocation(
      job.city,
      job.state,
      job.country
    ),

    // Experience

    experienceMin: job.experienceMin,

    experienceMax: job.experienceMax,

    experience: formatExperience(
      job.experienceMin,
      job.experienceMax
    ),

    // Salary

    salaryMin:
      job.salaryMin !== null
        ? Number(job.salaryMin)
        : null,

    salaryMax:
      job.salaryMax !== null
        ? Number(job.salaryMax)
        : null,

    salaryPeriod: job.salaryPeriod,

    currency: job.currency,

    showSalary: job.showSalary,

    // Vacancy information

    vacancies: job.vacancies,

    status: effectiveStatus,

    isFeatured: job.isFeatured,

    isUrgent: job.isUrgent,

    // Employer information

    employerName:
      job.employer.organizationName,

    employerLogo:
      job.employer.logo ?? "",

    isVerified:
      job.employer.verificationStatus ===
      "VERIFIED",

    employer: {
      id: job.employer.id,

      organizationName:
        job.employer.organizationName,

      organizationType:
        job.employer.organizationType,

      logo: job.employer.logo ?? "",

      description:
        job.employer.description ?? "",

      website:
        job.employer.website ?? "",

      city: job.employer.city ?? "",

      state: job.employer.state ?? "",

      country: job.employer.country,

      verificationStatus:
        job.employer.verificationStatus,

      isVerified:
        job.employer.verificationStatus ===
        "VERIFIED",
    },

    // Responsibilities

    responsibilities:
      job.responsibilities.map(
        (item) => ({
          id: item.id,

          description: item.description,

          sortOrder: item.sortOrder,
        })
      ),

    // Qualifications

    qualifications:
      job.qualifications.map(
        (item) => ({
          id: item.id,

          qualification:
            item.qualification,

          isRequired:
            item.isRequired,

          sortOrder:
            item.sortOrder,
        })
      ),

    // Certifications

    certifications:
      job.certifications.map(
        (item) => ({
          id: item.id,

          name: item.name,

          isRequired:
            item.isRequired,
        })
      ),

    // Skills

    skills:
      job.skills.map(
        (item) => ({
          id: item.id,

          name: item.name,

          isRequired:
            item.isRequired,
        })
      ),

    // Benefits

    benefits:
      job.benefits.map(
        (item) => ({
          id: item.id,

          description:
            item.description,

          sortOrder:
            item.sortOrder,
        })
      ),

    // Dates

    applicationDeadline:
      formatDate(
        job.applicationDeadline
      ),

    publishedAt:
      formatDate(job.publishedAt),

    postedAt:
      formatDate(job.publishedAt),

    closedAt:
      formatDate(job.closedAt),

    archivedAt:
      formatDate(job.archivedAt),

    createdAt:
      job.createdAt.toISOString(),

    updatedAt:
      job.updatedAt.toISOString(),

    // Available employer actions

    actions: {
      canEdit: [
        "DRAFT",
        "PUBLISHED",
        "PAUSED",
      ].includes(effectiveStatus),

      canPublish:
        effectiveStatus === "DRAFT",

      canPause:
        effectiveStatus === "PUBLISHED",

      canReopen:
        effectiveStatus === "PAUSED",

      canClose: [
        "PUBLISHED",
        "PAUSED",
      ].includes(effectiveStatus),

      canArchive: [
        "DRAFT",
        "PAUSED",
        "CLOSED",
        "EXPIRED",
      ].includes(effectiveStatus),

      canDelete:
        effectiveStatus === "DRAFT" &&
        job.publishedAt === null,
    },
  };
};

// ==========================================
// GET AUTHENTICATED EMPLOYER
// ==========================================

const getEmployerProfile = async (
  userId: string
) => {
  const employer =
    await jobRepository.findEmployerByUserId(
      userId
    );

  if (!employer) {
    throw new AppError(
      "Employer profile not found",
      404
    );
  }

  if (employer.user.role !== "EMPLOYER") {
    throw new AppError(
      "Only employers can manage jobs",
      403
    );
  }

  if (employer.user.status !== "ACTIVE") {
    throw new AppError(
      "Your employer account is not active",
      403
    );
  }

  return employer;
};

// ==========================================
// GET EMPLOYER-OWNED JOB
// ==========================================

const getOwnedJob = async (
  employerId: string,
  jobId: string
): Promise<JobWithRelations> => {
  const job =
    await jobRepository.findOwnedJob(
      employerId,
      jobId
    );

  if (!job) {
    throw new AppError(
      "Job not found",
      404
    );
  }

  return job;
};

// ==========================================
// VALIDATE JOB FOR PUBLISHING
// ==========================================

const validateJobForPublishing = (
  job: JobWithRelations
) => {
  if (!job.title.trim()) {
    throw new AppError(
      "Job title is required",
      400
    );
  }

  if (!job.specialty.trim()) {
    throw new AppError(
      "Job specialty is required",
      400
    );
  }

  if (job.description.trim().length < 20) {
    throw new AppError(
      "A valid job description is required",
      400
    );
  }

  if (
    !job.city.trim() ||
    !job.state.trim() ||
    !job.country.trim()
  ) {
    throw new AppError(
      "Complete job location is required",
      400
    );
  }

  if (job.vacancies < 1) {
    throw new AppError(
      "At least one vacancy is required",
      400
    );
  }

  if (job.experienceMin < 0) {
    throw new AppError(
      "Minimum experience cannot be negative",
      400
    );
  }

  if (
    job.experienceMax !== null &&
    job.experienceMax < job.experienceMin
  ) {
    throw new AppError(
      "Invalid experience range",
      400
    );
  }

  if (
    job.salaryMin !== null &&
    job.salaryMin.lessThan(0)
  ) {
    throw new AppError(
      "Minimum salary cannot be negative",
      400
    );
  }

  if (
    job.salaryMax !== null &&
    job.salaryMax.lessThan(0)
  ) {
    throw new AppError(
      "Maximum salary cannot be negative",
      400
    );
  }

  if (
    job.salaryMin !== null &&
    job.salaryMax !== null &&
    job.salaryMax.lessThan(job.salaryMin)
  ) {
    throw new AppError(
      "Invalid salary range",
      400
    );
  }

  if (
    isDeadlinePassed(
      job.applicationDeadline
    )
  ) {
    throw new AppError(
      "Application deadline must be in the future",
      400
    );
  }

  if (job.responsibilities.length === 0) {
    throw new AppError(
      "Add at least one job responsibility before publishing",
      400
    );
  }

  if (job.qualifications.length === 0) {
    throw new AppError(
      "Add at least one qualification before publishing",
      400
    );
  }
};

// ==========================================
// EMPLOYER PUBLISHING ELIGIBILITY
// ==========================================

const validateEmployerPublishingEligibility = (
  employer: Awaited<
    ReturnType<typeof getEmployerProfile>
  >
) => {
  if (employer.user.status !== "ACTIVE") {
    throw new AppError(
      "Your account is not active",
      403
    );
  }

  if (
    employer.verificationStatus ===
    "REJECTED"
  ) {
    throw new AppError(
      "Your organization verification was rejected. Contact support before publishing jobs.",
      403
    );
  }

  // During development, active employers
  // with PENDING or UNDER_REVIEW status
  // are allowed to publish jobs.
  //
  // Before production, enforce VERIFIED
  // status if required by business policy.
  //
  // Subscription and job posting limits
  // will be integrated later.
};

// ==========================================
// ALLOWED JOB STATUS TRANSITIONS
// ==========================================

const allowedTransitions: Record<
  JobStatusAction,
  {
    from: JobStatus[];
    to: JobStatus;
  }
> = {
  PUBLISH: {
    from: ["DRAFT"],
    to: "PUBLISHED",
  },

  PAUSE: {
    from: ["PUBLISHED"],
    to: "PAUSED",
  },

  REOPEN: {
    from: ["PAUSED"],
    to: "PUBLISHED",
  },

  CLOSE: {
    from: [
      "PUBLISHED",
      "PAUSED",
    ],
    to: "CLOSED",
  },

  ARCHIVE: {
    from: [
      "DRAFT",
      "PAUSED",
      "CLOSED",
      "EXPIRED",
    ],
    to: "ARCHIVED",
  },
};

// ==========================================
// CHANGE JOB STATUS
// ==========================================

const changeJobStatus = async (
  userId: string,
  jobId: string,
  action: JobStatusAction
) => {
  const params = jobIdSchema.parse({
    id: jobId,
  });

  const employer =
    await getEmployerProfile(userId);

  let job = await getOwnedJob(
    employer.id,
    params.id
  );

  // Persist expired status before
  // processing another status action.

  if (
    job.status === "PUBLISHED" &&
    isDeadlinePassed(
      job.applicationDeadline
    )
  ) {
    job =
      await jobRepository.updateStatus(
        employer.id,
        job.id,
        "PUBLISHED",
        "EXPIRED",
        job.updatedAt
      );
  }

  const transition =
    allowedTransitions[action];

  if (
    !transition.from.includes(
      job.status
    )
  ) {
    throw new AppError(
      `Cannot perform ${action.toLowerCase()} on a job with ${job.status} status`,
      409
    );
  }

  if (
    action === "PUBLISH" ||
    action === "REOPEN"
  ) {
    validateEmployerPublishingEligibility(
      employer
    );

    validateJobForPublishing(job);

    if (job.isFeatured) {
      await entitlementService.assertCapability(
        prisma,
        userId,
        "featuredJobAccess",
        "EMPLOYER"
      );
    }
  }

  if (action === "PUBLISH") {
    const updatedJob = await prisma.$transaction(async (tx) => {
      // Reserve + finalize atomically on direct publish until Phase 3 approval queue splits these steps
      await entitlementService.reserveJobQuota(tx, userId, job.id);
      await entitlementService.finalizeJobReservation(tx, job.id, {
        allowExpiredReservationApproval: false,
      });

      return jobRepository.updateStatus(
        employer.id,
        job.id,
        job.status,
        transition.to,
        job.updatedAt,
        tx
      );
    });

    return formatJob(updatedJob);
  }

  if (action === "REOPEN") {
    const ent = await entitlementService.getEffectiveEntitlements(userId);
    if (!ent.hasActivePlan) {
      throw new AppError(
        "An active Employer subscription is required to reopen a job.",
        403
      );
    }
  }

  const updatedJob =
    await jobRepository.updateStatus(
      employer.id,
      job.id,
      job.status,
      transition.to,
      job.updatedAt
    );

  return formatJob(updatedJob);
};

// ==========================================
// JOB SERVICE
// ==========================================

export const jobService = {
  // ========================================
  // 1. CREATE JOB
  // ========================================

  async createJob(
    userId: string,
    requestBody: unknown
  ) {
    const input =
      createJobSchema.parse(
        requestBody
      );

    const employer =
      await getEmployerProfile(
        userId
      );

    // Validate experience against
    // the default minimum value.

    const experienceMin =
      input.experienceMin ?? 0;

    if (
      input.experienceMax != null &&
      input.experienceMax < experienceMin
    ) {
      throw new AppError(
        "Invalid experience range",
        400
      );
    }

    const job =
      await jobRepository.create(
        employer.id,
        input
      );

    return formatJob(job);
  },

  // ========================================
  // 2. GET EMPLOYER JOBS
  // ========================================

  async getEmployerJobs(
    userId: string,
    requestQuery: unknown
  ) {
    const filters =
      employerJobFilterSchema.parse(
        requestQuery
      );

    const employer =
      await getEmployerProfile(
        userId
      );

    // Synchronize expired jobs so that
    // status filtering remains consistent.

    await jobRepository.expireOutdatedJobs();

    const result =
      await jobRepository.findEmployerJobs(
        employer.id,
        filters
      );

    return {
      jobs: result.jobs.map(formatJob),

      total: result.total,

      page: result.page,

      limit: result.limit,

      totalPages: result.totalPages,

      hasNextPage:
        result.hasNextPage,

      hasPreviousPage:
        result.hasPreviousPage,
    };
  },

  // ========================================
  // 3. GET SINGLE JOB
  // ========================================

  async getEmployerJobById(
    userId: string,
    jobId: string
  ) {
    const params =
      jobIdSchema.parse({
        id: jobId,
      });

    const employer =
      await getEmployerProfile(
        userId
      );

    const job = await getOwnedJob(
      employer.id,
      params.id
    );

    return formatJob(job);
  },

  // ========================================
  // 4. UPDATE JOB
  // ========================================

  async updateJob(
    userId: string,
    jobId: string,
    requestBody: unknown
  ) {
    const params =
      jobIdSchema.parse({
        id: jobId,
      });

    const input =
      updateJobSchema.parse(
        requestBody
      );

    const employer =
      await getEmployerProfile(
        userId
      );

    const existingJob =
      await getOwnedJob(
        employer.id,
        params.id
      );

    const status =
      getEffectiveStatus(existingJob);

    if (
      ![
        "DRAFT",
        "PUBLISHED",
        "PAUSED",
      ].includes(status)
    ) {
      throw new AppError(
        "This job cannot be edited in its current status",
        409
      );
    }

    // Published jobs must retain
    // their required information.

    if (status === "PUBLISHED") {
      if (
        input.responsibilities !==
          undefined &&
        input.responsibilities.length === 0
      ) {
        throw new AppError(
          "A published job must have at least one responsibility",
          400
        );
      }

      if (
        input.qualifications !==
          undefined &&
        input.qualifications.length === 0
      ) {
        throw new AppError(
          "A published job must have at least one qualification",
          400
        );
      }
    }

    const updatedJob =
      await jobRepository.update(
        employer.id,
        params.id,
        input
      );

    return formatJob(updatedJob);
  },

  // ========================================
  // 5. DELETE DRAFT JOB
  // ========================================

  async deleteJob(
    userId: string,
    jobId: string
  ) {
    const params =
      jobIdSchema.parse({
        id: jobId,
      });

    const employer =
      await getEmployerProfile(
        userId
      );

    const job = await getOwnedJob(
      employer.id,
      params.id
    );

    if (
      job.status !== "DRAFT" ||
      job.publishedAt !== null
    ) {
      throw new AppError(
        "Only unpublished draft jobs can be deleted",
        409
      );
    }

    return jobRepository.deleteDraft(
      employer.id,
      params.id
    );
  },

  // ========================================
  // 6. PUBLISH JOB
  // ========================================

  async publishJob(
    userId: string,
    jobId: string
  ) {
    return changeJobStatus(
      userId,
      jobId,
      "PUBLISH"
    );
  },

  // ========================================
  // 7. PAUSE JOB
  // ========================================

  async pauseJob(
    userId: string,
    jobId: string
  ) {
    return changeJobStatus(
      userId,
      jobId,
      "PAUSE"
    );
  },

  // ========================================
  // 8. REOPEN JOB
  // ========================================

  async reopenJob(
    userId: string,
    jobId: string
  ) {
    return changeJobStatus(
      userId,
      jobId,
      "REOPEN"
    );
  },

  // ========================================
  // 9. CLOSE JOB
  // ========================================

  async closeJob(
    userId: string,
    jobId: string
  ) {
    return changeJobStatus(
      userId,
      jobId,
      "CLOSE"
    );
  },

  // ========================================
  // 10. ARCHIVE JOB
  // ========================================

  async archiveJob(
    userId: string,
    jobId: string
  ) {
    return changeJobStatus(
      userId,
      jobId,
      "ARCHIVE"
    );
  },

  // ========================================
  // 11. EMPLOYER JOB STATISTICS
  // ========================================

  async getJobStatistics(
    userId: string
  ) {
    const employer =
      await getEmployerProfile(
        userId
      );

    await jobRepository.expireOutdatedJobs();

    return jobRepository.getEmployerStatistics(
      employer.id
    );
  },
};
