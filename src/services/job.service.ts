
import { jobInclude, jobRepository } from "../repositories/job.repository";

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
import type { Prisma } from "../generated/prisma/client";

import type {
  JobStatusAction,
  UpdateJobInput,
} from "../types/job.types";

import { AppError } from "../utils/AppError";
import { prisma } from "../config/database";
import { entitlementService } from "./entitlement.service";
import { createNotification } from "./notification.service";
import { recordAuditLog } from "./audit.service";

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

    submittedAt:
      formatDate(job.submittedAt),

    reviewedAt:
      formatDate(job.reviewedAt),

    rejectionReason:
      job.rejectionReason ?? null,

    approvalType:
      job.approvalType ?? null,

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
        "REJECTED",
        "PUBLISHED",
        "PAUSED",
      ].includes(effectiveStatus),

      canSubmit:
        effectiveStatus === "DRAFT" ||
        effectiveStatus === "REJECTED",

      canWithdraw:
        effectiveStatus === "PENDING_APPROVAL",

      canPublish:
        effectiveStatus === "DRAFT" ||
        effectiveStatus === "REJECTED",

      canPause:
        effectiveStatus === "PUBLISHED",

      canReopen:
        effectiveStatus === "PAUSED" &&
        job.publishedAt !== null,

      canClose: [
        "PUBLISHED",
        "PAUSED",
      ].includes(effectiveStatus),

      canArchive: [
        "DRAFT",
        "PENDING_APPROVAL",
        "REJECTED",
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
      "Your organization verification was rejected. Contact support or submit updated verification documents before submitting jobs.",
      403
    );
  }

  if (
    employer.verificationStatus !==
    "VERIFIED"
  ) {
    throw new AppError(
      "Your organization must be verified by administration before submitting or publishing jobs. You can save drafts in the meantime.",
      403
    );
  }
};

const normStr = (v: string | null | undefined) =>
  (v ?? "").trim().replace(/\s+/g, " ");

const normNum = (v: unknown) =>
  v === null || v === undefined ? null : Number(v);

const hasMaterialJobChange = (
  existing: JobWithRelations,
  input: UpdateJobInput
): boolean => {
  if (
    input.title !== undefined &&
    normStr(input.title) !== normStr(existing.title)
  ) {
    return true;
  }
  if (
    input.description !== undefined &&
    input.description.trim() !== existing.description.trim()
  ) {
    return true;
  }
  if (
    input.specialty !== undefined &&
    normStr(input.specialty) !== normStr(existing.specialty)
  ) {
    return true;
  }
  if (
    input.jobType !== undefined &&
    input.jobType !== existing.jobType
  ) {
    return true;
  }
  if (
    (input.country !== undefined &&
      normStr(input.country) !== normStr(existing.country)) ||
    (input.state !== undefined &&
      normStr(input.state) !== normStr(existing.state)) ||
    (input.city !== undefined &&
      normStr(input.city) !== normStr(existing.city)) ||
    (input.address !== undefined &&
      normStr(input.address) !== normStr(existing.address))
  ) {
    return true;
  }
  if (
    (input.salaryMin !== undefined &&
      normNum(input.salaryMin) !== normNum(existing.salaryMin)) ||
    (input.salaryMax !== undefined &&
      normNum(input.salaryMax) !== normNum(existing.salaryMax)) ||
    (input.salaryPeriod !== undefined &&
      input.salaryPeriod !== existing.salaryPeriod) ||
    (input.currency !== undefined &&
      normStr(input.currency).toUpperCase() !== existing.currency.toUpperCase())
  ) {
    return true;
  }
  if (input.qualifications !== undefined) {
    const prevQ = existing.qualifications.map((q) =>
      `${normStr(q.qualification)}:${q.isRequired}`
    );
    const nextQ = input.qualifications.map((q) =>
      `${normStr(q.qualification)}:${q.isRequired ?? true}`
    );
    if (JSON.stringify(prevQ) !== JSON.stringify(nextQ)) return true;
  }
  if (input.responsibilities !== undefined) {
    const prevR = existing.responsibilities.map((r) => normStr(r.description));
    const nextR = input.responsibilities.map((r) => normStr(r.description));
    if (JSON.stringify(prevR) !== JSON.stringify(nextR)) return true;
  }
  if (input.certifications !== undefined) {
    const prevC = existing.certifications.map((c) =>
      `${normStr(c.name)}:${c.isRequired}`
    );
    const nextC = input.certifications.map((c) =>
      `${normStr(c.name)}:${c.isRequired ?? true}`
    );
    if (JSON.stringify(prevC) !== JSON.stringify(nextC)) return true;
  }
  if (input.skills !== undefined) {
    const prevS = existing.skills.map((s) =>
      `${normStr(s.name)}:${s.isRequired}`
    );
    const nextS = input.skills.map((s) =>
      `${normStr(s.name)}:${s.isRequired ?? true}`
    );
    if (JSON.stringify(prevS) !== JSON.stringify(nextS)) return true;
  }
  return false;
};

async function notifyAdminsPendingJob(
  tx: Prisma.TransactionClient,
  job: { id: string; title: string; organizationName: string },
  kind: "SUBMITTED" | "RESUBMITTED" | "MATERIAL_EDIT"
) {
  const admins = await tx.user.findMany({
    where: { role: "ADMIN", status: "ACTIVE" },
    select: { id: true },
  });
  const title =
    kind === "MATERIAL_EDIT"
      ? "Material Job Edit Pending Approval"
      : kind === "RESUBMITTED"
        ? "Job Resubmitted for Approval"
        : "New Job Pending Approval";
  const message =
    kind === "MATERIAL_EDIT"
      ? `${job.organizationName} updated "${job.title}" and requires Admin reapproval.`
      : kind === "RESUBMITTED"
        ? `${job.organizationName} corrected and resubmitted "${job.title}" for approval.`
        : `${job.organizationName} submitted "${job.title}" for Admin approval.`;

  for (const admin of admins) {
    const recentDup = await tx.notification.findFirst({
      where: {
        userId: admin.id,
        entityType: "Job",
        entityId: job.id,
        title,
        isRead: false,
      },
      select: { id: true },
    });
    if (recentDup) continue;

    await createNotification(tx, {
      userId: admin.id,
      type: "JOB_MODERATION",
      title,
      message,
      link: "/admin/jobs?status=PENDING_APPROVAL",
      entityType: "Job",
      entityId: job.id,
    });
  }
}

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
  SUBMIT: {
    from: ["DRAFT", "REJECTED"],
    to: "PENDING_APPROVAL",
  },

  WITHDRAW: {
    from: ["PENDING_APPROVAL"],
    to: "DRAFT",
  },

  PUBLISH: {
    from: ["DRAFT", "REJECTED"],
    to: "PENDING_APPROVAL",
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
      "PENDING_APPROVAL",
      "REJECTED",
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

  if (action === "SUBMIT" || action === "PUBLISH") {
    const updatedJob = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM jobs WHERE id = ${params.id} FOR UPDATE`;
      const lockedJob = await tx.job.findFirst({
        where: { id: params.id, employerId: employer.id },
        include: jobInclude,
      });
      if (!lockedJob) {
        throw new AppError("Job not found", 404);
      }

      if (lockedJob.status === "PENDING_APPROVAL") {
        throw new AppError(
          "This job is already pending Admin approval.",
          409
        );
      }

      if (lockedJob.status !== "DRAFT" && lockedJob.status !== "REJECTED") {
        throw new AppError(
          `Cannot submit a job with ${lockedJob.status} status`,
          409
        );
      }

      validateEmployerPublishingEligibility(employer);
      validateJobForPublishing(lockedJob);

      if (lockedJob.isFeatured) {
        await entitlementService.assertCapability(
          tx,
          userId,
          "featuredJobAccess",
          "EMPLOYER"
        );
      }

      const finalizedRes = await tx.jobQuotaReservation.findFirst({
        where: { jobId: lockedJob.id, status: "FINALIZED" },
        select: { id: true },
      });
      const isMaterialEditReapproval =
        lockedJob.approvalType === "MATERIAL_EDIT" &&
        (Boolean(finalizedRes) || lockedJob.publishedAt !== null);

      if (!isMaterialEditReapproval) {
        await entitlementService.reserveJobQuota(tx, userId, lockedJob.id);
      }

      const now = new Date();
      const updated = await tx.job.update({
        where: { id: lockedJob.id },
        data: {
          status: "PENDING_APPROVAL",
          approvalType: isMaterialEditReapproval ? "MATERIAL_EDIT" : "INITIAL",
          submittedAt: now,
          rejectionReason: null,
          updatedAt: now,
        },
        include: jobInclude,
      });

      const wasRejected = lockedJob.status === "REJECTED";
      await notifyAdminsPendingJob(
        tx,
        {
          id: updated.id,
          title: updated.title,
          organizationName: employer.organizationName,
        },
        isMaterialEditReapproval
          ? "MATERIAL_EDIT"
          : wasRejected
            ? "RESUBMITTED"
            : "SUBMITTED"
      );

      await recordAuditLog(tx, {
        actorUserId: userId,
        action: wasRejected ? "JOB_RESUBMITTED" : "JOB_SUBMITTED",
        entityType: "Job",
        entityId: updated.id,
        metadata: {
          approvalType: updated.approvalType,
          previousStatus: lockedJob.status,
          newStatus: "PENDING_APPROVAL",
        },
      });

      return updated;
    });

    return formatJob(updatedJob);
  }

  let job = await getOwnedJob(
    employer.id,
    params.id
  );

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

  if (action === "WITHDRAW" || action === "ARCHIVE") {
    const updatedJob = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM jobs WHERE id = ${job.id} FOR UPDATE`;
      if (job.status === "PENDING_APPROVAL") {
        await entitlementService.releasePendingReservationIfExists(tx, job.id);
      }
      const nextStatus: JobStatus =
        action === "WITHDRAW"
          ? job.publishedAt !== null
            ? "REJECTED"
            : "DRAFT"
          : "ARCHIVED";

      const res = await tx.job.update({
        where: { id: job.id, employerId: employer.id },
        data: {
          status: nextStatus,
          ...(nextStatus === "ARCHIVED" ? { archivedAt: new Date() } : {}),
          updatedAt: new Date(),
        },
        include: jobInclude,
      });

      await recordAuditLog(tx, {
        actorUserId: userId,
        action:
          action === "WITHDRAW"
            ? "JOB_SUBMISSION_WITHDRAWN"
            : "JOB_ARCHIVED",
        entityType: "Job",
        entityId: res.id,
        metadata: {
          previousStatus: job.status,
          newStatus: nextStatus,
        },
      });

      return res;
    });

    return formatJob(updatedJob);
  }

  if (action === "REOPEN") {
    validateEmployerPublishingEligibility(employer);
    validateJobForPublishing(job);

    if (job.publishedAt === null) {
      throw new AppError(
        "Only previously Admin-approved jobs can be reopened.",
        403
      );
    }

    if (job.isFeatured) {
      await entitlementService.assertCapability(
        prisma,
        userId,
        "featuredJobAccess",
        "EMPLOYER"
      );
    }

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
        "REJECTED",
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

    const isApprovedJob =
      (status === "PUBLISHED" || status === "PAUSED") &&
      existingJob.publishedAt !== null;
    const materialChanged =
      isApprovedJob && hasMaterialJobChange(existingJob, input);

    if (materialChanged) {
      validateEmployerPublishingEligibility(employer);
    }

    const updatedJob =
      await jobRepository.update(
        employer.id,
        params.id,
        input,
        materialChanged
          ? {
              status: "PENDING_APPROVAL",
              approvalType: "MATERIAL_EDIT",
              submittedAt: new Date(),
              rejectionReason: null,
            }
          : undefined,
        materialChanged
          ? async (tx, updated) => {
              await notifyAdminsPendingJob(
                tx,
                {
                  id: updated.id,
                  title: updated.title,
                  organizationName: employer.organizationName,
                },
                "MATERIAL_EDIT"
              );
              await recordAuditLog(tx, {
                actorUserId: userId,
                action: "JOB_MATERIAL_EDIT_SUBMITTED",
                entityType: "Job",
                entityId: updated.id,
                metadata: {
                  previousStatus: existingJob.status,
                  newStatus: "PENDING_APPROVAL",
                },
              });
            }
          : undefined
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

  async submitJob(
    userId: string,
    jobId: string
  ) {
    return changeJobStatus(
      userId,
      jobId,
      "SUBMIT"
    );
  },

  async withdrawSubmission(
    userId: string,
    jobId: string
  ) {
    return changeJobStatus(
      userId,
      jobId,
      "WITHDRAW"
    );
  },

  async publishJob(
    userId: string,
    jobId: string
  ) {
    return changeJobStatus(
      userId,
      jobId,
      "SUBMIT"
    );
  },

  async getModerationLogs(
    userId: string,
    jobId: string
  ) {
    const params = jobIdSchema.parse({ id: jobId });
    const employer = await getEmployerProfile(userId);
    await getOwnedJob(employer.id, params.id);

    return prisma.jobModerationLog.findMany({
      where: { jobId: params.id },
      orderBy: { createdAt: "desc" },
      include: {
        admin: { select: { fullName: true, email: true } },
      },
    });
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
