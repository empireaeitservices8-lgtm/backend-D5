import { z } from "zod";

export const employerApplicationsQuerySchema = z.object({
  jobId: z.string().uuid().optional(),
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
  search: z.string().trim().optional(),
  sort: z.enum(["LATEST", "OLDEST", "UPDATED"]).default("LATEST"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

export const updateApplicationStatusSchema = z.object({
  status: z.enum([
    "UNDER_REVIEW",
    "SHORTLISTED",
    "INTERVIEW_SCHEDULED",
    "SELECTED",
    "REJECTED",
  ]),
  note: z.string().trim().max(1000).optional(),
  employerNotes: z.string().trim().max(2000).optional(),
});

export const updateEmployerNotesSchema = z.object({
  employerNotes: z.string().trim().max(2000),
});

