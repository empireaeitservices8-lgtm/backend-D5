import { z } from "zod";

export const applyJobSchema = z.object({
  jobId: z.string().uuid("Valid job ID is required"),
  coverLetter: z
    .string()
    .trim()
    .max(2000, "Cover letter must not exceed 2000 characters")
    .optional()
    .default(""),
  resumeId: z
    .string({
      error: "Please select or upload a resume before submitting your application.",
    })
    .uuid("Please select or upload a resume before submitting your application."),
  credentialIds: z
    .array(z.string().uuid("Valid credential ID is required"))
    .max(10, "You can attach up to 10 credentials per application")
    .optional()
    .default([]),
});

export const jobSeekerApplicationsQuerySchema = z.object({
  search: z.string().trim().optional(),
  status: z
    .enum([
      "SUBMITTED",
      "UNDER_REVIEW",
      "SHORTLISTED",
      "INTERVIEW_SCHEDULED",
      "SELECTED",
      "REJECTED",
      "WITHDRAWN",
    ])
    .optional(),
  sort: z.enum(["LATEST", "OLDEST", "UPDATED"]).default("LATEST"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

