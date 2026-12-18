import {
  profileRepository,
  ProfileWithRelations,
} from "../repositories/profile.repository";

import { updateProfileSchema } from "../validators/profile.validator";
import { AppError } from "../utils/AppError";
import { prisma } from "../config/database";
import { entitlementService } from "./entitlement.service";

const formatDate = (
  value: Date | null
): string | null => {
  return value
    ? value.toISOString().split("T")[0]
    : null;
};

const formatProfile = (
  profile: ProfileWithRelations
) => {
  return {
    id: profile.id,
    userId: profile.userId,

    // Personal information

    fullName: profile.user.fullName,
    email: profile.user.email,
    phone: profile.user.phone ?? "",
    profileImage: profile.profileImage ?? "",

    city: profile.city ?? "",
    state: profile.state ?? "",
    country: profile.country,

    // Professional information

    designation: profile.designation ?? "",
    specialty: profile.specialty ?? "",
    experienceYears: profile.experienceYears,
    professionalSummary: profile.professionalSummary ?? "",

    // Education

    education: profile.education.map((item) => ({
      id: item.id,
      degree: item.degree,
      institution: item.institution,
      specialization: item.specialization ?? "",
      graduationYear: item.graduationYear,
    })),

    // Work experience

    workExperience: profile.workExperience.map((item) => ({
      id: item.id,
      organization: item.organization,
      designation: item.designation,
      startDate: formatDate(item.startDate),
      endDate: formatDate(item.endDate),
      currentlyWorking: item.currentlyWorking,
      responsibilities: item.responsibilities ?? "",
    })),

    // Skills

    skills: profile.skills.map((item) => item.name),

    // Certifications

    certifications: profile.certifications.map((item) => ({
      id: item.id,
      name: item.name,
      issuingOrganization: item.issuingOrganization,
      issueDate: formatDate(item.issueDate),
      expiryDate: formatDate(item.expiryDate),
    })),

    // Professional registrations

    registrations: profile.registrations.map((item) => ({
      id: item.id,
      councilName: item.councilName,
      registrationNumber: item.registrationNumber,
      registrationDate: formatDate(item.registrationDate),
      expiryDate: formatDate(item.expiryDate),
    })),

    // Languages

    languages: profile.languages.map((item) => ({
      id: item.id,
      language: item.language,
      proficiency: item.proficiency,
    })),

    // Career preferences

    careerPreferences: {
      preferredLocation: profile.preferredLocation ?? "",
      preferredJobType: profile.preferredJobType ?? "",

      expectedSalary: profile.expectedSalary !== null
        ? Number(profile.expectedSalary)
        : null,

      availability: profile.availability ?? "",
      willingToRelocate: profile.willingToRelocate,
    },

    // Privacy settings

    visibleToEmployers: profile.visibleToEmployers,
    showContactDetails: profile.showContactDetails,
    openToWork: profile.openToWork,

    // Verification

    isVerified: profile.user.isVerified,
    verificationStatus: profile.verificationStatus,

    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };
};

type FormattedProfile = ReturnType<typeof formatProfile>;

const calculateProfileCompletion = (
  profile: FormattedProfile
): number => {
  let score = 0;

  // Personal information - 20%

  if (profile.fullName) score += 5;
  if (profile.phone) score += 5;
  if (profile.city && profile.state) score += 5;
  if (profile.profileImage) score += 5;

  // Professional information - 20%

  if (profile.designation) score += 5;
  if (profile.specialty) score += 5;
  if (profile.professionalSummary) score += 10;

  // Education - 20%

  if (profile.education.length > 0) {
    score += 20;
  }

  // Skills - 15%

  if (profile.skills.length > 0) {
    score += 15;
  }

  // Languages - 10%

  if (profile.languages.length > 0) {
    score += 10;
  }

  // Career preferences - 15%

  if (profile.careerPreferences.preferredLocation) {
    score += 5;
  }

  if (profile.careerPreferences.preferredJobType) {
    score += 5;
  }

  if (profile.careerPreferences.availability) {
    score += 5;
  }

  return Math.min(score, 100);
};

const buildProfileResponse = (
  profile: ProfileWithRelations
) => {
  const formatted = formatProfile(profile);

  return {
    ...formatted,
    profileCompletion: calculateProfileCompletion(formatted),
  };
};

export const profileService = {
  async getProfile(userId: string) {
    const profile =
      await profileRepository.findByUserId(userId);

    if (!profile) {
      throw new AppError("Job seeker profile not found", 404);
    }

    return buildProfileResponse(profile);
  },

  async updateProfile(
    userId: string,
    requestBody: unknown
  ) {
    const validatedData =
      updateProfileSchema.parse(requestBody);

    if (validatedData.visibleToEmployers === true) {
      await entitlementService.assertCapability(
        prisma,
        userId,
        "portfolioAccess",
        "JOB_SEEKER"
      );
    }

    const profile = await profileRepository.update(
      userId,
      validatedData
    );

    return buildProfileResponse(profile);
  },
};