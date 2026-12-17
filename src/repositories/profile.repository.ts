
import { prisma } from "../config/database";
import { Prisma } from "../generated/prisma/client";
import { UpdateProfileInput } from "../types/profile.types";
import { AppError } from "../utils/AppError";

const profileInclude = {
  user: {
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      isVerified: true,
    },
  },

  education: true,
  workExperience: true,
  skills: true,
  certifications: true,
  registrations: true,
  languages: true,
} satisfies Prisma.JobSeekerProfileInclude;

export type ProfileWithRelations =
  Prisma.JobSeekerProfileGetPayload<{
    include: typeof profileInclude;
  }>;

const toDate = (value: string): Date => {
  return new Date(`${value}T00:00:00.000Z`);
};

const nullableDate = (
  value?: string | null
): Date | null => {
  return value ? toDate(value) : null;
};

const uniqueBy = <T>(
  items: T[],
  getKey: (item: T) => string
): T[] => {
  const seen = new Set<string>();

  return items.filter((item) => {
    const key = getKey(item).trim().toLowerCase();

    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
};

export const profileRepository = {
  // ==========================================
  // GET JOB SEEKER PROFILE
  // ==========================================

  async findByUserId(userId: string) {
    return prisma.jobSeekerProfile.findUnique({
      where: { userId },
      include: profileInclude,
    });
  },

  // ==========================================
  // UPDATE JOB SEEKER PROFILE
  // ==========================================

  async update(
    userId: string,
    input: UpdateProfileInput
  ) {
    return prisma.$transaction(
      async (tx) => {
        const existingProfile =
          await tx.jobSeekerProfile.findUnique({
            where: { userId },
            select: { id: true },
          });

        if (!existingProfile) {
          throw new AppError(
            "Job seeker profile not found",
            404
          );
        }

        // ==========================================
        // UPDATE USER PERSONAL INFORMATION
        // ==========================================

        if (
          input.fullName !== undefined ||
          input.phone !== undefined
        ) {
          await tx.user.update({
            where: { id: userId },
            data: {
              fullName: input.fullName,
              phone:
                input.phone === ""
                  ? null
                  : input.phone,
            },
          });
        }

        const preferences = input.careerPreferences;

        // ==========================================
        // PROFILE INFORMATION
        // ==========================================

        const profileData: Prisma.JobSeekerProfileUpdateInput = {
          city: input.city,
          state: input.state,
          country: input.country,

          designation: input.designation,
          specialty: input.specialty,
          experienceYears: input.experienceYears,
          professionalSummary: input.professionalSummary,

          // Career preferences

          preferredLocation:
            preferences?.preferredLocation,

          preferredJobType:
            preferences?.preferredJobType,

          expectedSalary:
            preferences?.expectedSalary,

          availability:
            preferences?.availability,

          willingToRelocate:
            preferences?.willingToRelocate,

          // Privacy settings

          visibleToEmployers:
            input.visibleToEmployers,

          showContactDetails:
            input.showContactDetails,

          openToWork:
            input.openToWork,
        };

        // ==========================================
        // EDUCATION
        // ==========================================

        if (input.education !== undefined) {
          profileData.education = {
            deleteMany: {},

            create: input.education.map((item) => ({
              degree: item.degree,
              institution: item.institution,
              specialization: item.specialization,
              graduationYear: item.graduationYear,
            })),
          };
        }

        // ==========================================
        // WORK EXPERIENCE
        // ==========================================

        if (input.workExperience !== undefined) {
          profileData.workExperience = {
            deleteMany: {},

            create: input.workExperience.map((item) => ({
              organization: item.organization,
              designation: item.designation,

              startDate: toDate(item.startDate),

              endDate: item.currentlyWorking
                ? null
                : nullableDate(item.endDate),

              currentlyWorking: item.currentlyWorking,

              responsibilities: item.responsibilities,
            })),
          };
        }

        // ==========================================
        // PROFESSIONAL SKILLS
        // ==========================================

        if (input.skills !== undefined) {
          const skills = uniqueBy(
            input.skills.map((skill) =>
              skill.trim().replace(/\s+/g, " ")
            ),
            (skill) => skill
          );

          profileData.skills = {
            deleteMany: {},

            create: skills.map((name) => ({
              name,
            })),
          };
        }

        // ==========================================
        // CERTIFICATIONS
        // ==========================================

        if (input.certifications !== undefined) {
          profileData.certifications = {
            deleteMany: {},

            create: input.certifications.map((item) => ({
              name: item.name,

              issuingOrganization:
                item.issuingOrganization,

              issueDate: toDate(item.issueDate),

              expiryDate:
                nullableDate(item.expiryDate),
            })),
          };
        }

        // ==========================================
        // PROFESSIONAL REGISTRATIONS
        // ==========================================

        if (input.registrations !== undefined) {
          const registrations = uniqueBy(
            input.registrations,

            (item) =>
              JSON.stringify([
                item.councilName.toLowerCase(),
                item.registrationNumber.toLowerCase(),
              ])
          );

          profileData.registrations = {
            deleteMany: {},

            create: registrations.map((item) => ({
              councilName: item.councilName,

              registrationNumber:
                item.registrationNumber,

              registrationDate:
                toDate(item.registrationDate),

              expiryDate:
                nullableDate(item.expiryDate),
            })),
          };
        }

        // ==========================================
        // LANGUAGES
        // ==========================================

        if (input.languages !== undefined) {
          const languages = uniqueBy(
            input.languages,
            (item) => item.language
          );

          profileData.languages = {
            deleteMany: {},

            create: languages.map((item) => ({
              language: item.language,
              proficiency: item.proficiency,
            })),
          };
        }

        // ==========================================
        // SAVE UPDATED PROFILE
        // ==========================================

        return tx.jobSeekerProfile.update({
          where: { userId },
          data: profileData,
          include: profileInclude,
        });
      },

      // ==========================================
      // TRANSACTION CONFIGURATION FOR TIDB CLOUD
      // ==========================================

      {
        maxWait: 10000,
        timeout: 30000,
      }
    );
  },

  // ==========================================
  // UPDATE PROFILE IMAGE
  // ==========================================

  async updateProfileImage(
    userId: string,
    imageUrl: string
  ) {
    return prisma.jobSeekerProfile.update({
      where: { userId },

      data: {
        profileImage: imageUrl,
      },

      include: profileInclude,
    });
  },
};
