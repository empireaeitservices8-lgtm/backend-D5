
import { z } from "zod";

const emailSchema = z
  .string()
  .trim()
  .email("Enter a valid email address.")
  .max(255)
  .transform((email) => email.toLowerCase());

const passwordSchema = z
  .string()
  .min(12, "Password must contain at least 12 characters.")
  .refine(
    (password) => Buffer.byteLength(password, "utf8") <= 72,
    "Password must not exceed 72 bytes."
  );

const optionalText = (max: number) =>
  z.string().trim().max(max).optional();

export const registerSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Full name is required.")
      .max(150),

    email: emailSchema,

    phone: z
      .string()
      .trim()
      .regex(
        /^\+?[0-9\s-]{7,20}$/,
        "Enter a valid phone number."
      )
      .optional()
      .or(z.literal("")),

    password: passwordSchema,

    role: z.enum(["JOB_SEEKER", "EMPLOYER"]),

    organizationName: optionalText(255),
    organizationType: optionalText(100),
    designation: optionalText(150),

    planId: optionalText(100),

    billingCycle: z
      .enum(["monthly", "yearly"])
      .optional(),

    acceptTerms: z.boolean().refine(
      (value) => value === true,
      "You must accept the terms and conditions."
    ),
  })
  .superRefine((data, ctx) => {
    if (data.role === "EMPLOYER") {
      if (!data.organizationName) {
        ctx.addIssue({
          code: "custom",
          path: ["organizationName"],
          message: "Organization name is required.",
        });
      }

      if (!data.organizationType) {
        ctx.addIssue({
          code: "custom",
          path: ["organizationType"],
          message: "Organization type is required.",
        });
      }
    }
  });

export const loginSchema = z.object({
  email: emailSchema,

  password: z
    .string()
    .min(1, "Password is required.")
    .refine(
      (password) => Buffer.byteLength(password, "utf8") <= 72,
      "Invalid password length."
    ),

  role: z.enum([
    "JOB_SEEKER",
    "EMPLOYER",
    "ADMIN",
  ]),
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z.object({
  token: z
    .string()
    .regex(
      /^[a-f0-9]{64}$/,
      "Invalid password reset token."
    ),

  password: passwordSchema,
});

export const changePasswordSchema = z.object({
  currentPassword: z
    .string()
    .min(1, "Current password is required.")
    .refine(
      (password) => Buffer.byteLength(password, "utf8") <= 72,
      "Invalid password length."
    ),
  newPassword: passwordSchema,
});

export const verifyEmailSchema = z.object({
  token: z
    .string()
    .regex(/^[a-f0-9]{64}$/, "Invalid verification token."),
});

export const deactivateAccountSchema = z.object({
  password: z.string().min(1, "Password is required to confirm deactivation."),
  reason: z.string().trim().max(500).optional(),
});

export type RegisterInput = z.infer<
  typeof registerSchema
>;

export type LoginInput = z.infer<
  typeof loginSchema
>;

export type ForgotPasswordInput = z.infer<
  typeof forgotPasswordSchema
>;

export type ResetPasswordInput = z.infer<
  typeof resetPasswordSchema
>;
