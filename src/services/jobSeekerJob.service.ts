
import {
  jobSeekerJobRepository,
} from "../repositories/jobSeekerJob.repository";

import type {
  JobWithRelations,
} from "../repositories/job.repository";

import {
  jobSeekerJobFilterSchema,
  jobIdSchema,
} from "../validators/job.validator";

import { AppError } from "../utils/AppError";

// ==========================================
// FORMAT EXPERIENCE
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
    return `${min} ${
      min === 1 ? "year" : "years"
    }`;
  }

  return `${min}-${max} years`;
};

// ==========================================
// FORMAT JOB LOCATION
// ==========================================

const formatLocation = (
  job: JobWithRelations
): string => {
  return [
    job.city,
    job.state,
    job.country,
  ]
    .filter(Boolean)
    .join(", ");
};

// ==========================================
// FORMAT JOB CARD RESPONSE
// ==========================================

const formatJobCard = (
  job: JobWithRelations
) => {
  const isVerified =
    job.employer.verificationStatus ===
    "VERIFIED";

  return {
    id: job.id,

    employerId: job.employerId,

    title: job.title,

    specialty: job.specialty,

    department: job.department ?? "",

    employerName:
      job.employer.organizationName,

    employerLogo:
      job.employer.logo ?? "",

    organizationType:
      job.employer.organizationType,

    isVerified,

    location: formatLocation(job),

    country: job.country,

    state: job.state,

    city: job.city,

    jobType: job.jobType,

    workMode: job.workMode,

    experienceMin: job.experienceMin,

    experienceMax: job.experienceMax,

    experience: formatExperience(
      job.experienceMin,
      job.experienceMax
    ),

    salaryMin:
      job.showSalary &&
      job.salaryMin !== null
        ? Number(job.salaryMin)
        : null,

    salaryMax:
      job.showSalary &&
      job.salaryMax !== null
        ? Number(job.salaryMax)
        : null,

    salaryPeriod: job.salaryPeriod,

    currency: job.currency,

    showSalary: job.showSalary,

    vacancies: job.vacancies,

    isFeatured: job.isFeatured,

    isUrgent: job.isUrgent,

    status: job.status,

    postedAt:
      job.publishedAt?.toISOString() ??
      job.createdAt.toISOString(),

    applicationDeadline:
      job.applicationDeadline
        ?.toISOString() ?? null,

    skills: job.skills.map(
      (item) => item.name
    ),

    canApply:
      job.status === "PUBLISHED" &&
      job.vacancies > 0 &&
      (
        job.applicationDeadline === null ||
        job.applicationDeadline.getTime() >
          Date.now()
      ),
  };
};

// ==========================================
// FORMAT COMPLETE JOB DETAILS
// ==========================================

const formatJobDetails = (
  job: JobWithRelations
) => {
  return {
    ...formatJobCard(job),

    description: job.description,

    address: job.address ?? "",

    responsibilities:
      job.responsibilities.map(
        (item) => item.description
      ),

    qualifications:
      job.qualifications.map(
        (item) => item.qualification
      ),

    certifications:
      job.certifications.map(
        (item) => item.name
      ),

    skills:
      job.skills.map(
        (item) => item.name
      ),

    benefits:
      job.benefits.map(
        (item) => item.description
      ),

    qualificationDetails:
      job.qualifications.map(
        (item) => ({
          id: item.id,

          qualification:
            item.qualification,

          isRequired:
            item.isRequired,
        })
      ),

    certificationDetails:
      job.certifications.map(
        (item) => ({
          id: item.id,

          name: item.name,

          isRequired:
            item.isRequired,
        })
      ),

    skillDetails:
      job.skills.map(
        (item) => ({
          id: item.id,

          name: item.name,

          isRequired:
            item.isRequired,
        })
      ),

    employerDescription:
      job.employer.description ?? "",

    employer: {
      id: job.employer.id,

      name:
        job.employer.organizationName,

      organizationType:
        job.employer.organizationType,

      logo:
        job.employer.logo ?? "",

      description:
        job.employer.description ?? "",

      website:
        job.employer.website ?? "",

      city:
        job.employer.city ?? "",

      state:
        job.employer.state ?? "",

      country:
        job.employer.country,

      isVerified:
        job.employer.verificationStatus ===
        "VERIFIED",
    },
  };
};

// ==========================================
// JOB SEEKER JOB SERVICE
// ==========================================

export const jobSeekerJobService = {
  // ========================================
  // 1. GET AVAILABLE JOBS
  // ========================================

  async getJobs(
    requestQuery: unknown
  ) {
    const filters =
      jobSeekerJobFilterSchema.parse(
        requestQuery
      );

    const result =
      await jobSeekerJobRepository
        .findAvailableJobs({
          ...filters,

          page: filters.page ?? 1,

          limit: filters.limit ?? 10,

          sort: filters.sort ?? "LATEST",
        });

    return {
      jobs:
        result.jobs.map(formatJobCard),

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
  // 2. GET JOB DETAILS
  // ========================================

  async getJobById(
    jobId: string
  ) {
    const params =
      jobIdSchema.parse({
        id: jobId,
      });

    const job =
      await jobSeekerJobRepository
        .findAvailableJobById(
          params.id
        );

    if (!job) {
      throw new AppError(
        "Job not found or no longer available",
        404
      );
    }

    return formatJobDetails(job);
  },
};
