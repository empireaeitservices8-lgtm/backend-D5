
import { prisma } from "../config/database";

import { Prisma } from "../generated/prisma/client";

import type {
  JobSeekerJobFilters,
  JobSortOption,
} from "../types/job.types";

import {
  jobInclude,
  type JobWithRelations,
} from "./job.repository";

// ==========================================
// AVAILABLE JOB CONDITIONS
// ==========================================

const getAvailableJobWhere = (
  now: Date = new Date()
): Prisma.JobWhereInput => ({
  status: "PUBLISHED",

  vacancies: {
    gt: 0,
  },

  employer: {
    verificationStatus: {
      not: "REJECTED",
    },

    user: {
      status: "ACTIVE",
      role: "EMPLOYER",
    },
  },

  OR: [
    {
      applicationDeadline: null,
    },
    {
      applicationDeadline: {
        gt: now,
      },
    },
  ],
});

// ==========================================
// JOB SORTING
// ==========================================

const getOrderBy = (
  sort: JobSortOption
): Prisma.JobOrderByWithRelationInput[] => {
  switch (sort) {
    case "OLDEST":
      return [
        { publishedAt: "asc" },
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
        { publishedAt: "desc" },
        { id: "desc" },
      ];
  }
};

// ==========================================
// SEARCH AND FILTER CONDITIONS
// ==========================================

const buildJobWhere = (
  filters: JobSeekerJobFilters
): Prisma.JobWhereInput => {
  const conditions: Prisma.JobWhereInput[] = [
    getAvailableJobWhere(),
  ];

  // Search

  if (filters.search) {
    const search = filters.search.trim();

    conditions.push({
      OR: [
        {
          title: {
            contains: search,
          },
        },
        {
          specialty: {
            contains: search,
          },
        },
        {
          department: {
            contains: search,
          },
        },
        {
          description: {
            contains: search,
          },
        },
        {
          employer: {
            organizationName: {
              contains: search,
            },
          },
        },
        {
          skills: {
            some: {
              name: {
                contains: search,
              },
            },
          },
        },
        {
          qualifications: {
            some: {
              qualification: {
                contains: search,
              },
            },
          },
        },
      ],
    });
  }

  // Location search

  if (filters.location) {
    conditions.push({
      OR: [
        {
          city: {
            contains: filters.location,
          },
        },
        {
          state: {
            contains: filters.location,
          },
        },
        {
          country: {
            contains: filters.location,
          },
        },
        {
          address: {
            contains: filters.location,
          },
        },
      ],
    });
  }

  // Specialty

  if (filters.specialty) {
    conditions.push({
      specialty: {
        contains: filters.specialty,
      },
    });
  }

  // Employment type

  if (filters.jobType) {
    conditions.push({
      jobType: filters.jobType,
    });
  }

  // Work mode

  if (filters.workMode) {
    conditions.push({
      workMode: filters.workMode,
    });
  }

  // Country

  if (filters.country) {
    conditions.push({
      country: {
        equals: filters.country,
      },
    });
  }

  // State

  if (filters.state) {
    conditions.push({
      state: {
        equals: filters.state,
      },
    });
  }

  // City

  if (filters.city) {
    conditions.push({
      city: {
        equals: filters.city,
      },
    });
  }

  // Experience

  if (filters.experience !== undefined) {
    conditions.push({
      experienceMin: {
        lte: filters.experience,
      },

      OR: [
        {
          experienceMax: null,
        },
        {
          experienceMax: {
            gte: filters.experience,
          },
        },
      ],
    });
  }

  // Salary filtering and sorting

  const isSalarySort =
    filters.sort === "SALARY_HIGH" ||
    filters.sort === "SALARY_LOW";

  if (
    filters.minSalary !== undefined ||
    isSalarySort
  ) {
    conditions.push({
      showSalary: true,

      currency: filters.currency ?? "INR",

      salaryPeriod:
        filters.salaryPeriod ?? "MONTHLY",
    });
  } else {
    if (filters.currency) {
      conditions.push({
        currency: filters.currency,
      });
    }

    if (filters.salaryPeriod) {
      conditions.push({
        salaryPeriod: filters.salaryPeriod,
      });
    }
  }

  // Minimum acceptable salary

  if (filters.minSalary !== undefined) {
    conditions.push({
      OR: [
        {
          salaryMax: {
            gte: new Prisma.Decimal(
              filters.minSalary
            ),
          },
        },
        {
          salaryMax: null,

          salaryMin: {
            gte: new Prisma.Decimal(
              filters.minSalary
            ),
          },
        },
      ],
    });
  }

  // Exclude jobs without comparable salary
  // values when salary sorting is selected.

  if (filters.sort === "SALARY_HIGH") {
    conditions.push({
      salaryMax: {
        not: null,
      },
    });
  }

  if (filters.sort === "SALARY_LOW") {
    conditions.push({
      salaryMin: {
        not: null,
      },
    });
  }

  // Verified employers

  if (filters.verifiedOnly === true) {
    conditions.push({
      employer: {
        verificationStatus: "VERIFIED",
      },
    });
  }

  // Featured jobs

  if (filters.featuredOnly === true) {
    conditions.push({
      isFeatured: true,
    });
  }

  // Urgent jobs

  if (filters.urgentOnly === true) {
    conditions.push({
      isUrgent: true,
    });
  }

  return {
    AND: conditions,
  };
};

// ==========================================
// JOB SEEKER JOB REPOSITORY
// ==========================================

export const jobSeekerJobRepository = {
  // ========================================
  // 1. GET AVAILABLE JOBS
  // ========================================

  async findAvailableJobs(
    filters: JobSeekerJobFilters
  ) {
    const where = buildJobWhere(filters);

    const skip =
      (filters.page - 1) * filters.limit;

    const [jobs, total] =
      await prisma.$transaction([
        prisma.job.findMany({
          where,

          include: jobInclude,

          orderBy: getOrderBy(filters.sort),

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
  // 2. GET AVAILABLE JOB DETAILS
  // ========================================

  async findAvailableJobById(
    jobId: string
  ): Promise<JobWithRelations | null> {
    return prisma.job.findFirst({
      where: {
        AND: [
          {
            id: jobId,
          },
          getAvailableJobWhere(),
        ],
      },

      include: jobInclude,
    });
  },
};
