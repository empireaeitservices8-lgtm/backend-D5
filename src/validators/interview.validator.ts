import { z } from "zod";

export const createInterviewSchema = z
  .object({
    applicationId: z.string().uuid("Valid application ID is required"),
    mode: z.enum(["ONLINE", "IN_PERSON"]),
    scheduledAt: z.string().refine(
      (v) => !Number.isNaN(Date.parse(v)) && Date.parse(v) > Date.now(),
      "Interview date and time must be in the future"
    ),
    durationMinutes: z.coerce.number().int().min(10).max(240).default(30),
    location: z.string().trim().max(255).optional(),
    meetingLink: z.string().trim().max(500).optional(),
    instructions: z.string().trim().max(2000).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.mode === "ONLINE" && !data.meetingLink?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["meetingLink"],
        message: "Meeting link is required for online interviews",
      });
    }
    if (data.mode === "IN_PERSON" && !data.location?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["location"],
        message: "Interview location is required for in-person interviews",
      });
    }
  });

export const rescheduleInterviewSchema = z.object({
  mode: z.enum(["ONLINE", "IN_PERSON"]).optional(),
  scheduledAt: z
    .string()
    .refine(
      (v) => !Number.isNaN(Date.parse(v)) && Date.parse(v) > Date.now(),
      "Interview date and time must be in the future"
    )
    .optional(),
  durationMinutes: z.coerce.number().int().min(10).max(240).optional(),
  location: z.string().trim().max(255).optional(),
  meetingLink: z.string().trim().max(500).optional(),
  instructions: z.string().trim().max(2000).optional(),
});

export const cancelInterviewSchema = z.object({
  cancelReason: z.string().trim().max(1000).optional(),
});

export const interviewQuerySchema = z.object({
  scope: z.enum(["UPCOMING", "HISTORY", "ALL"]).default("ALL"),
  status: z
    .enum(["SCHEDULED", "RESCHEDULED", "COMPLETED", "CANCELLED"])
    .optional(),
  jobId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

