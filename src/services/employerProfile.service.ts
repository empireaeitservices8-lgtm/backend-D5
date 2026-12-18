import { prisma } from "../config/database";
import { AppError } from "../utils/AppError";
import { optimizeAndUploadImage } from "../utils/cloudinaryUpload";
import { updateEmployerProfileSchema } from "../validators/employerProfile.validator";

function formatEmployerProfile(
  profile: NonNullable<
    Awaited<ReturnType<typeof prisma.employerProfile.findUnique>>
  > & {
    user: {
      fullName: string;
      email: string | null;
      phone: string | null;
      isVerified: boolean;
    };
  }
) {
  const checks = [
    Boolean(profile.organizationName?.trim()),
    Boolean(profile.organizationType?.trim()),
    Boolean(profile.description?.trim()),
    Boolean(profile.contactEmail?.trim() || profile.user.email),
    Boolean(profile.contactPhone?.trim() || profile.user.phone),
    Boolean(profile.city?.trim() && profile.state?.trim()),
    Boolean(profile.registrationNumber?.trim()),
  ];

  const completion = Math.round(
    (checks.filter(Boolean).length / checks.length) * 100
  );

  return {
    id: profile.id,
    userId: profile.userId,
    fullName: profile.user.fullName,
    email: profile.user.email ?? "",
    phone: profile.user.phone ?? "",
    organizationName: profile.organizationName,
    organizationType: profile.organizationType,
    designation: profile.designation ?? "",
    logo: profile.logo ?? "",
    coverImage: profile.coverImage ?? "",
    description: profile.description ?? "",
    website: profile.website ?? "",
    contactEmail: profile.contactEmail ?? "",
    contactPhone: profile.contactPhone ?? "",
    address: profile.address ?? "",
    city: profile.city ?? "",
    state: profile.state ?? "",
    country: profile.country,
    pincode: profile.pincode ?? "",
    registrationNumber: profile.registrationNumber ?? "",
    establishedYear: profile.establishedYear,
    employeeCount: profile.employeeCount ?? "",
    verificationStatus: profile.verificationStatus,
    isVerified: profile.verificationStatus === "VERIFIED",
    profileCompletion: completion,
    createdAt: profile.createdAt.toISOString(),
    updatedAt: profile.updatedAt.toISOString(),
  };
}

export const employerProfileService = {
  async getProfile(userId: string) {
    const profile = await prisma.employerProfile.findUnique({
      where: { userId },
      include: {
        user: {
          select: {
            fullName: true,
            email: true,
            phone: true,
            isVerified: true,
          },
        },
      },
    });

    if (!profile) {
      throw new AppError("Employer profile not found", 404);
    }

    return formatEmployerProfile(profile);
  },

  async updateProfile(userId: string, body: unknown) {
    const parsed = updateEmployerProfileSchema.parse(body);

    const existing = await prisma.employerProfile.findUnique({
      where: { userId },
      select: { id: true },
    });

    if (!existing) {
      throw new AppError("Employer profile not found", 404);
    }

    await prisma.$transaction(async (tx) => {
      if (parsed.fullName !== undefined || parsed.phone !== undefined) {
        await tx.user.update({
          where: { id: userId },
          data: {
            ...(parsed.fullName !== undefined
              ? { fullName: parsed.fullName }
              : {}),
            ...(parsed.phone !== undefined
              ? { phone: parsed.phone || null }
              : {}),
          },
        });
      }

      await tx.employerProfile.update({
        where: { id: existing.id },
        data: {
          ...(parsed.organizationName !== undefined
            ? { organizationName: parsed.organizationName }
            : {}),
          ...(parsed.organizationType !== undefined
            ? { organizationType: parsed.organizationType }
            : {}),
          ...(parsed.designation !== undefined
            ? { designation: parsed.designation || null }
            : {}),
          ...(parsed.description !== undefined
            ? { description: parsed.description || null }
            : {}),
          ...(parsed.website !== undefined
            ? { website: parsed.website || null }
            : {}),
          ...(parsed.contactEmail !== undefined
            ? { contactEmail: parsed.contactEmail || null }
            : {}),
          ...(parsed.contactPhone !== undefined
            ? { contactPhone: parsed.contactPhone || null }
            : {}),
          ...(parsed.address !== undefined
            ? { address: parsed.address || null }
            : {}),
          ...(parsed.city !== undefined
            ? { city: parsed.city || null }
            : {}),
          ...(parsed.state !== undefined
            ? { state: parsed.state || null }
            : {}),
          ...(parsed.country !== undefined
            ? { country: parsed.country }
            : {}),
          ...(parsed.pincode !== undefined
            ? { pincode: parsed.pincode || null }
            : {}),
          ...(parsed.registrationNumber !== undefined
            ? { registrationNumber: parsed.registrationNumber || null }
            : {}),
          ...(parsed.establishedYear !== undefined
            ? { establishedYear: parsed.establishedYear }
            : {}),
          ...(parsed.employeeCount !== undefined
            ? { employeeCount: parsed.employeeCount || null }
            : {}),
        },
      });
    });

    return this.getProfile(userId);
  },

  async uploadLogo(userId: string, file?: Express.Multer.File) {
    if (!file || !file.buffer?.length) {
      throw new AppError("Please select a logo image", 400);
    }

    const url = await optimizeAndUploadImage({
      buffer: file.buffer,
      publicId: `d5-connect/employer-logos/${userId}`,
      width: 500,
      height: 500,
    });

    await prisma.employerProfile.update({
      where: { userId },
      data: { logo: url },
    });

    return this.getProfile(userId);
  },

  async uploadCover(userId: string, file?: Express.Multer.File) {
    if (!file || !file.buffer?.length) {
      throw new AppError("Please select a cover image", 400);
    }

    const url = await optimizeAndUploadImage({
      buffer: file.buffer,
      publicId: `d5-connect/employer-covers/${userId}`,
      width: 1400,
      height: 500,
    });

    await prisma.employerProfile.update({
      where: { userId },
      data: { coverImage: url },
    });

    return this.getProfile(userId);
  },
};

