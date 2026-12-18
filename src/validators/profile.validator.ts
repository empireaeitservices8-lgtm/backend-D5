import { z } from "zod";
import {
  mandatoryDesignationSchema,
  nullableOptionalPhoneSchema,
  optionalDesignationSchema,
  personalNameSchema,
} from "./common.validator";

const optionalText = (max: number) =>
  z.string()
    .trim()
    .max(max)
    .nullable()
    .optional();

const dateSchema = z.iso.date();

const optionalDateSchema = z.preprocess(
  (value) => value === "" ? null : value,
  dateSchema.nullable().optional()
);

const recordId = z.string().max(100).optional();

export const educationSchema = z.object({
  id: recordId,
  degree: z.string().trim().min(1).max(150),
  institution: z.string().trim().min(1).max(255),
  specialization: optionalText(150),

  graduationYear: z.coerce
    .number()
    .int()
    .min(1900)
    .max(2100),
});

export const workExperienceSchema = z.object({
  id: recordId,
  organization: z.string().trim().min(1).max(255),
  designation: mandatoryDesignationSchema,
  startDate: dateSchema,
  endDate: optionalDateSchema,
  currentlyWorking: z.boolean(),
  responsibilities: optionalText(5000),
}).superRefine((data, ctx) => {
  if (data.currentlyWorking && data.endDate) {
    ctx.addIssue({
      code: "custom",
      path: ["endDate"],
      message: "Current employment cannot have an end date",
    });
  }

  if (!data.currentlyWorking && !data.endDate) {
    ctx.addIssue({
      code: "custom",
      path: ["endDate"],
      message: "End date is required for previous employment",
    });
  }

  if (data.endDate && data.endDate < data.startDate) {
    ctx.addIssue({
      code: "custom",
      path: ["endDate"],
      message: "End date cannot be before start date",
    });
  }
});

export const certificationSchema = z.object({
  id: recordId,
  name: z.string().trim().min(1).max(255),
  issuingOrganization: z.string().trim().min(1).max(255),
  issueDate: dateSchema,
  expiryDate: optionalDateSchema,
}).refine(
  (data) => !data.expiryDate || data.expiryDate >= data.issueDate,
  {
    path: ["expiryDate"],
    message: "Expiry date cannot be before issue date",
  }
);

export const professionalRegistrationSchema = z.object({
  id: recordId,
  councilName: z.string().trim().min(1).max(255),
  registrationNumber: z.string().trim().min(1).max(100),
  registrationDate: dateSchema,
  expiryDate: optionalDateSchema,
}).refine(
  (data) =>
    !data.expiryDate ||
    data.expiryDate >= data.registrationDate,
  {
    path: ["expiryDate"],
    message: "Expiry date cannot be before registration date",
  }
);

export const languageSchema = z.object({
  id: recordId,
  language: z.string().trim().min(1).max(100),
  proficiency: z.string().trim().min(1).max(50),
});

export const careerPreferencesSchema = z.object({
  preferredLocation: optionalText(255),
  preferredJobType: optionalText(50),

  expectedSalary: z.preprocess(
    (value) => value === "" ? null : value,
    z.coerce.number()
      .finite()
      .min(0)
      .max(9999999999.99)
      .nullable()
      .optional()
  ),

  availability: optionalText(100),
  willingToRelocate: z.boolean().optional(),
});

export const updateProfileSchema = z.object({
  fullName: personalNameSchema.optional(),

  phone: nullableOptionalPhoneSchema,

  city: optionalText(100),
  state: optionalText(100),
  country: z.string().trim().min(1).max(100).optional(),

  designation: optionalDesignationSchema,
  specialty: optionalText(150),

  experienceYears: z.coerce
    .number()
    .int()
    .min(0)
    .max(80)
    .optional(),

  professionalSummary: optionalText(5000),

  education: z.array(educationSchema).max(50).optional(),

  workExperience: z.array(workExperienceSchema)
    .max(50)
    .optional(),

  skills: z.array(
    z.string().trim().min(1).max(150)
  ).max(100).optional(),

  certifications: z.array(certificationSchema)
    .max(50)
    .optional(),

  registrations: z.array(professionalRegistrationSchema)
    .max(50)
    .optional(),

  languages: z.array(languageSchema).max(30).optional(),

  careerPreferences: careerPreferencesSchema.optional(),

  visibleToEmployers: z.boolean().optional(),
  showContactDetails: z.boolean().optional(),
  openToWork: z.boolean().optional(),
});

export type UpdateProfileRequest = z.infer<
  typeof updateProfileSchema
>;