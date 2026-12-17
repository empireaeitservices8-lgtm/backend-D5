import { z } from "zod";

export const uploadResumeSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Resume title must be at least 2 characters")
    .max(120, "Resume title must not exceed 120 characters"),
});

export const updateResumeSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Resume title must be at least 2 characters")
      .max(120, "Resume title must not exceed 120 characters")
      .optional(),
    isDefault: z.boolean().optional(),
  })
  .refine(
    (data) => data.name !== undefined || data.isDefault !== undefined,
    { message: "At least one field must be provided" }
  );

