import { z } from "zod";

export const updateEmployerProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(150).optional(),
  phone: z.string().trim().max(20).optional().nullable(),
  organizationName: z.string().trim().min(2).max(255).optional(),
  organizationType: z.string().trim().min(2).max(100).optional(),
  designation: z.string().trim().max(150).optional().nullable(),
  description: z.string().trim().max(5000).optional().nullable(),
  website: z
    .string()
    .trim()
    .max(500)
    .refine(
      (v) => !v || /^https?:\/\//i.test(v),
      "Website URL must start with http:// or https://"
    )
    .optional()
    .nullable(),
  contactEmail: z
    .string()
    .trim()
    .email("Enter a valid contact email")
    .max(255)
    .optional()
    .or(z.literal(""))
    .nullable(),
  contactPhone: z.string().trim().max(20).optional().nullable(),
  address: z.string().trim().max(1000).optional().nullable(),
  city: z.string().trim().max(100).optional().nullable(),
  state: z.string().trim().max(100).optional().nullable(),
  country: z.string().trim().min(2).max(100).optional(),
  pincode: z.string().trim().max(20).optional().nullable(),
  registrationNumber: z.string().trim().max(100).optional().nullable(),
  establishedYear: z
    .union([
      z.coerce
        .number()
        .int()
        .min(1800)
        .max(new Date().getFullYear()),
      z.literal(""),
      z.null(),
    ])
    .optional()
    .transform((v) => (v === "" || v === undefined ? null : v)),
  employeeCount: z.string().trim().max(50).optional().nullable(),
});

