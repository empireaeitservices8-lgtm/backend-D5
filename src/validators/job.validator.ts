
import { z } from "zod";

// ==========================================
// ENUM VALIDATORS
// ==========================================

export const jobStatusSchema = z.enum([
  "DRAFT",
  "PENDING_APPROVAL",
  "REJECTED",
  "PUBLISHED",
  "PAUSED",
  "CLOSED",
  "EXPIRED",
  "ARCHIVED",
]);

export const jobTypeSchema = z.enum([
  "FULL_TIME",
  "PART_TIME",
  "CONTRACT",
  "LOCUM",
]);

export const workModeSchema = z.enum([
  "ON_SITE",
  "REMOTE",
  "HYBRID",
]);

export const salaryPeriodSchema = z.enum([
  "HOURLY",
  "DAILY",
  "MONTHLY",
  "YEARLY",
]);

export const jobSortSchema = z.enum([
  "LATEST",
  "OLDEST",
  "SALARY_HIGH",
  "SALARY_LOW",
  "TITLE_ASC",
]);

// ==========================================
// REUSABLE VALIDATORS
// ==========================================

const requiredText = (
  min: number,
  max: number
) =>
  z.string()
    .trim()
    .min(min)
    .max(max);

const optionalText = (max: number) =>
  z.preprocess(
    (value) =>
      typeof value === "string" &&
      value.trim() === ""
        ? null
        : value,

    z.string()
      .trim()
      .max(max)
      .nullable()
      .optional()
  );

const optionalSearchText = (max: number) =>
  z.preprocess(
    (value) =>
      typeof value === "string" &&
      value.trim() === ""
        ? undefined
        : value,

    z.string()
      .trim()
      .max(max)
      .optional()
  );

const currencySchema = z.string()
  .trim()
  .toUpperCase()
  .regex(
    /^[A-Z]{3}$/,
    "Currency must be a three-letter code"
  );

const salarySchema = z.number()
  .finite()
  .min(0, "Salary cannot be negative")
  .max(9999999999.99)
  .nullable()
  .optional();

const queryNumber = (
  min: number,
  max: number,
  integer = false
) =>
  z.preprocess(
    (value) => {
      if (value === undefined) {
        return undefined;
      }

      if (typeof value === "string") {
        const trimmed = value.trim();

        if (!trimmed) return undefined;

        return Number(trimmed);
      }

      return value;
    },

    (
      integer
        ? z.number().int()
        : z.number()
    )
      .finite()
      .min(min)
      .max(max)
      .optional()
  );

const queryBoolean = z.preprocess(
  (value) => {
    if (value === "true") return true;
    if (value === "false") return false;

    return value;
  },

  z.boolean().optional()
);

// ==========================================
// APPLICATION DEADLINE
// ==========================================

const applicationDeadlineSchema = z.preprocess(
  (value) =>
    value === "" ? null : value,

  z.iso.datetime({
    offset: true,
  })
    .nullable()
    .optional()
);

// ==========================================
// JOB RESPONSIBILITY VALIDATOR
// ==========================================

export const jobResponsibilitySchema = z.strictObject({
  description: requiredText(3, 2000),
});

// ==========================================
// JOB QUALIFICATION VALIDATOR
// ==========================================

export const jobQualificationSchema = z.strictObject({
  qualification: requiredText(2, 255),

  isRequired: z.boolean().optional(),
});

// ==========================================
// JOB CERTIFICATION VALIDATOR
// ==========================================

export const jobCertificationSchema = z.strictObject({
  name: requiredText(2, 255),

  isRequired: z.boolean().optional(),
});

// ==========================================
// JOB SKILL VALIDATOR
// ==========================================

export const jobSkillSchema = z.strictObject({
  name: requiredText(2, 150),

  isRequired: z.boolean().optional(),
});

// ==========================================
// JOB BENEFIT VALIDATOR
// ==========================================

export const jobBenefitSchema = z.strictObject({
  description: requiredText(2, 255),
});

// ==========================================
// BASE JOB SCHEMA
// ==========================================

const baseJobSchema = z.strictObject({
  title: requiredText(3, 255),

  specialty: requiredText(2, 150),

  department: optionalText(150),

  description: requiredText(20, 10000),

  jobType: jobTypeSchema,

  workMode: workModeSchema.optional(),

  country: requiredText(2, 100).optional(),

  state: requiredText(2, 100),

  city: requiredText(2, 100),

  address: optionalText(2000),

  experienceMin: z.number()
    .int()
    .min(0)
    .max(80)
    .optional(),

  experienceMax: z.number()
    .int()
    .min(0)
    .max(80)
    .nullable()
    .optional(),

  salaryMin: salarySchema,

  salaryMax: salarySchema,

  salaryPeriod: salaryPeriodSchema.optional(),

  currency: currencySchema.optional(),

  showSalary: z.boolean().optional(),

  vacancies: z.number()
    .int()
    .min(1, "At least one vacancy is required")
    .max(10000)
    .optional(),

  isUrgent: z.boolean().optional(),

  applicationDeadline:
    applicationDeadlineSchema,

  responsibilities: z.array(
    jobResponsibilitySchema
  )
    .max(50)
    .optional(),

  qualifications: z.array(
    jobQualificationSchema
  )
    .max(50)
    .optional(),

  certifications: z.array(
    jobCertificationSchema
  )
    .max(50)
    .optional(),

  skills: z.array(
    jobSkillSchema
  )
    .max(100)
    .optional(),

  benefits: z.array(
    jobBenefitSchema
  )
    .max(50)
    .optional(),
});

// ==========================================
// CROSS-FIELD VALIDATION
// ==========================================

type JobValidationFields = {
  experienceMin?: number;
  experienceMax?: number | null;

  salaryMin?: number | null;
  salaryMax?: number | null;

  applicationDeadline?: string | null;

  certifications?: {
    name: string;
  }[];

  skills?: {
    name: string;
  }[];
};

const normalizeName = (value: string) =>
  value
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();

const validateJobFields = (
  data: JobValidationFields,
  ctx: z.RefinementCtx
) => {
  // Validate experience range

  if (
    data.experienceMin !== undefined &&
    data.experienceMax !== undefined &&
    data.experienceMax !== null &&
    data.experienceMax < data.experienceMin
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["experienceMax"],
      message:
        "Maximum experience must be greater than or equal to minimum experience",
    });
  }

  // Validate salary range

  if (
    data.salaryMin !== undefined &&
    data.salaryMin !== null &&
    data.salaryMax !== undefined &&
    data.salaryMax !== null &&
    data.salaryMax < data.salaryMin
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["salaryMax"],
      message:
        "Maximum salary must be greater than or equal to minimum salary",
    });
  }

  // Validate application deadline

  if (
    data.applicationDeadline &&
    new Date(data.applicationDeadline).getTime()
      <= Date.now()
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["applicationDeadline"],
      message:
        "Application deadline must be in the future",
    });
  }

  // Prevent duplicate certifications

  if (data.certifications) {
    const names = data.certifications.map(
      (item) => normalizeName(item.name)
    );

    if (new Set(names).size !== names.length) {
      ctx.addIssue({
        code: "custom",
        path: ["certifications"],
        message:
          "Duplicate certifications are not allowed",
      });
    }
  }

  // Prevent duplicate skills

  if (data.skills) {
    const names = data.skills.map(
      (item) => normalizeName(item.name)
    );

    if (new Set(names).size !== names.length) {
      ctx.addIssue({
        code: "custom",
        path: ["skills"],
        message:
          "Duplicate skills are not allowed",
      });
    }
  }
};

// ==========================================
// CREATE JOB VALIDATOR
// ==========================================

export const createJobSchema = baseJobSchema
  .superRefine((data, ctx) => {
    validateJobFields(data, ctx);
  });

// ==========================================
// UPDATE JOB VALIDATOR
// ==========================================

export const updateJobSchema = baseJobSchema
  .partial()
  .superRefine((data, ctx) => {
    if (Object.keys(data).length === 0) {
      ctx.addIssue({
        code: "custom",
        message:
          "At least one job field must be provided",
      });
    }

    validateJobFields(data, ctx);
  });

// ==========================================
// JOB ID VALIDATOR
// ==========================================

export const jobIdSchema = z.strictObject({
  id: z.uuid("Invalid job ID"),
});

// ==========================================
// EMPLOYER JOB FILTER VALIDATOR
// ==========================================

export const employerJobFilterSchema = z.strictObject({
  search: optionalSearchText(255),

  status: jobStatusSchema.optional(),

  specialty: optionalSearchText(150),

  jobType: jobTypeSchema.optional(),

  workMode: workModeSchema.optional(),

  state: optionalSearchText(100),

  city: optionalSearchText(100),

  isUrgent: queryBoolean,

  sort: jobSortSchema.default("LATEST"),

  page: queryNumber(
    1,
    100000,
    true
  ).default(1),

  limit: queryNumber(
    1,
    100,
    true
  ).default(10),
});

// ==========================================
// JOB SEEKER JOB FILTER VALIDATOR
// ==========================================

export const jobSeekerJobFilterSchema = z.strictObject({
  search: optionalSearchText(255),

  location: optionalSearchText(255),

  specialty: optionalSearchText(150),

  jobType: jobTypeSchema.optional(),

  workMode: workModeSchema.optional(),

  country: optionalSearchText(100),

  state: optionalSearchText(100),

  city: optionalSearchText(100),

  experience: queryNumber(
    0,
    80,
    true
  ),

  minSalary: queryNumber(
    0,
    9999999999.99
  ),

  salaryPeriod: salaryPeriodSchema.optional(),

  currency: currencySchema.optional(),

  verifiedOnly: queryBoolean,

  featuredOnly: queryBoolean,

  urgentOnly: queryBoolean,

  sort: jobSortSchema.default("LATEST"),

  page: queryNumber(
    1,
    100000,
    true
  ).default(1),

  limit: queryNumber(
    1,
    100,
    true
  ).default(10),
});

// ==========================================
// INFERRED REQUEST TYPES
// ==========================================

export type CreateJobRequest =
  z.infer<typeof createJobSchema>;

export type UpdateJobRequest =
  z.infer<typeof updateJobSchema>;

export type EmployerJobFilterRequest =
  z.infer<typeof employerJobFilterSchema>;

export type JobSeekerJobFilterRequest =
  z.infer<typeof jobSeekerJobFilterSchema>;

export type JobIdRequest =
  z.infer<typeof jobIdSchema>;
