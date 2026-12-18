import type {
  JobStatus,
  JobType,
  WorkMode,
  SalaryPeriod,
} from "../generated/prisma/client";

// ==========================================
// JOB RESPONSIBILITY
// ==========================================

export interface JobResponsibilityInput {
  description: string;
}

// ==========================================
// JOB QUALIFICATION
// ==========================================

export interface JobQualificationInput {
  qualification: string;
  isRequired?: boolean;
}

// ==========================================
// JOB CERTIFICATION
// ==========================================

export interface JobCertificationInput {
  name: string;
  isRequired?: boolean;
}

// ==========================================
// JOB SKILL
// ==========================================

export interface JobSkillInput {
  name: string;
  isRequired?: boolean;
}

// ==========================================
// JOB BENEFIT
// ==========================================

export interface JobBenefitInput {
  description: string;
}

// ==========================================
// CREATE JOB INPUT
// ==========================================

export interface CreateJobInput {
  title: string;
  specialty: string;
  department?: string | null;

  description: string;

  jobType: JobType;
  workMode?: WorkMode;

  country?: string;
  state: string;
  city: string;
  address?: string | null;

  experienceMin?: number;
  experienceMax?: number | null;

  salaryMin?: number | null;
  salaryMax?: number | null;

  salaryPeriod?: SalaryPeriod;
  currency?: string;
  showSalary?: boolean;

  vacancies?: number;

  isUrgent?: boolean;

  applicationDeadline?: string | null;

  responsibilities?: JobResponsibilityInput[];
  qualifications?: JobQualificationInput[];
  certifications?: JobCertificationInput[];
  skills?: JobSkillInput[];
  benefits?: JobBenefitInput[];
}

// ==========================================
// UPDATE JOB INPUT
// ==========================================

export type UpdateJobInput = Partial<CreateJobInput>;

// ==========================================
// JOB SORT OPTIONS
// ==========================================

export type JobSortOption =
  | "LATEST"
  | "OLDEST"
  | "SALARY_HIGH"
  | "SALARY_LOW"
  | "TITLE_ASC";

// ==========================================
// EMPLOYER JOB FILTERS
// ==========================================

export interface EmployerJobFilters {
  search?: string;

  status?: JobStatus;
  specialty?: string;

  jobType?: JobType;
  workMode?: WorkMode;

  state?: string;
  city?: string;

  isUrgent?: boolean;

  sort: JobSortOption;

  page: number;
  limit: number;
}

// ==========================================
// JOB SEEKER JOB FILTERS
// ==========================================

export interface JobSeekerJobFilters {
  search?: string;
  location?: string;

  specialty?: string;

  jobType?: JobType;
  workMode?: WorkMode;

  country?: string;
  state?: string;
  city?: string;

  experience?: number;
  minSalary?: number;

  salaryPeriod?: SalaryPeriod;
  currency?: string;

  verifiedOnly?: boolean;
  featuredOnly?: boolean;
  urgentOnly?: boolean;

  sort: JobSortOption;

  page: number;
  limit: number;
}

// ==========================================
// PAGINATION
// ==========================================

export interface JobPagination {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

// ==========================================
// PAGINATED JOB RESPONSE
// ==========================================

export interface PaginatedJobResponse<T> {
  jobs: T[];

  total: number;
  page: number;
  limit: number;
  totalPages: number;

  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

// ==========================================
// JOB STATUS ACTIONS
// ==========================================

export type JobStatusAction =
  | "SUBMIT"
  | "WITHDRAW"
  | "PUBLISH"
  | "PAUSE"
  | "REOPEN"
  | "CLOSE"
  | "ARCHIVE";

// ==========================================
// EMPLOYER JOB STATISTICS
// ==========================================

export interface EmployerJobStatistics {
  totalJobs: number;
  draftJobs: number;
  pendingApprovalJobs: number;
  rejectedJobs: number;
  publishedJobs: number;
  pausedJobs: number;
  closedJobs: number;
  expiredJobs: number;
  archivedJobs: number;
  urgentJobs: number;
}