import { prisma } from "../config/database";
import type { Resume } from "../generated/prisma/client";
import { AppError } from "../utils/AppError";
import {
  MAX_RESUMES_PER_USER,
  RESUME_MAX_SIZE_BYTES,
  type PrivateFileAvailability,
  checkPrivateFileAvailability,
  deletePrivateFile,
  savePrivateFile,
} from "../utils/storage";
import {
  uploadResumeSchema,
  updateResumeSchema,
} from "../validators/resume.validator";

function formatResume(
  resume: Resume,
  availability: PrivateFileAvailability = "AVAILABLE"
) {
  return {
    id: resume.id,
    name: resume.name,
    fileName: resume.fileName,
    fileSize: resume.fileSize,
    mimeType: resume.mimeType,
    fileUrl: `/api/v1/job-seeker/resumes/${resume.id}/download`,
    fileAvailable: availability !== "MISSING",
    availabilityStatus: availability,
    isDefault: resume.isDefault,
    uploadedAt: resume.createdAt.toISOString(),
    updatedAt: resume.updatedAt.toISOString(),
  };
}

async function getJobSeekerProfileOrFail(userId: string) {
  const profile = await prisma.jobSeekerProfile.findUnique({
    where: { userId },
    select: { id: true },
  });

  if (!profile) {
    throw new AppError("Job seeker profile not found", 404);
  }

  return profile;
}

export const resumeService = {
  async listResumes(userId: string) {
    const profile = await getJobSeekerProfileOrFail(userId);

    const resumes = await prisma.resume.findMany({
      where: {
        jobSeekerId: profile.id,
        isArchived: false,
      },
      orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
    });

    const availabilities = await Promise.all(
      resumes.map((r) => checkPrivateFileAvailability(r.storagePath))
    );

    return resumes.map((r, idx) => formatResume(r, availabilities[idx]));
  },

  async getResumeById(userId: string, resumeId: string) {
    const profile = await getJobSeekerProfileOrFail(userId);

    const resume = await prisma.resume.findFirst({
      where: {
        id: resumeId,
        jobSeekerId: profile.id,
        isArchived: false,
      },
    });

    if (!resume) {
      throw new AppError("Resume not found", 404);
    }

    const availability = await checkPrivateFileAvailability(resume.storagePath);
    return formatResume(resume, availability);
  },

  async uploadResume(
    userId: string,
    body: unknown,
    file?: Express.Multer.File
  ) {
    if (!file || !file.buffer?.length) {
      throw new AppError("Please select a PDF resume file", 400);
    }

    if (file.size > RESUME_MAX_SIZE_BYTES) {
      throw new AppError("Resume file must not exceed 5 MB", 400);
    }

    const pdfSignature = file.buffer.subarray(0, 5).toString("ascii");
    if (pdfSignature !== "%PDF-") {
      throw new AppError("Invalid PDF file format", 400);
    }

    const { name } = uploadResumeSchema.parse(body);
    const profile = await getJobSeekerProfileOrFail(userId);

    const activeCount = await prisma.resume.count({
      where: {
        jobSeekerId: profile.id,
        isArchived: false,
      },
    });

    if (activeCount >= MAX_RESUMES_PER_USER) {
      throw new AppError(
        `Maximum limit of ${MAX_RESUMES_PER_USER} resumes reached`,
        400
      );
    }

    const stored = await savePrivateFile({
      folder: "resumes",
      ownerId: profile.id,
      originalName: file.originalname,
      buffer: file.buffer,
      extension: "pdf",
    });

    try {
      const created = await prisma.resume.create({
        data: {
          jobSeekerId: profile.id,
          name,
          fileName: stored.safeFileName,
          storagePath: stored.storagePath,
          mimeType: "application/pdf",
          fileSize: file.size,
          isDefault: activeCount === 0,
        },
      });

      return formatResume(created);
    } catch (error) {
      await deletePrivateFile(stored.storagePath);
      throw error;
    }
  },

  async updateResume(userId: string, resumeId: string, body: unknown) {
    const payload = updateResumeSchema.parse(body);
    const profile = await getJobSeekerProfileOrFail(userId);

    const existing = await prisma.resume.findFirst({
      where: {
        id: resumeId,
        jobSeekerId: profile.id,
        isArchived: false,
      },
    });

    if (!existing) {
      throw new AppError("Resume not found", 404);
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (payload.isDefault === true) {
        await tx.resume.updateMany({
          where: {
            jobSeekerId: profile.id,
            isArchived: false,
          },
          data: { isDefault: false },
        });
      }

      return tx.resume.update({
        where: { id: existing.id },
        data: {
          ...(payload.name !== undefined ? { name: payload.name } : {}),
          ...(payload.isDefault !== undefined
            ? { isDefault: payload.isDefault }
            : {}),
        },
      });
    });

    return formatResume(updated);
  },

  async setDefaultResume(userId: string, resumeId: string) {
    return this.updateResume(userId, resumeId, { isDefault: true });
  },

  async deleteResume(userId: string, resumeId: string) {
    const profile = await getJobSeekerProfileOrFail(userId);

    const existing = await prisma.resume.findFirst({
      where: {
        id: resumeId,
        jobSeekerId: profile.id,
        isArchived: false,
      },
      include: {
        _count: {
          select: { applications: true },
        },
      },
    });

    if (!existing) {
      throw new AppError("Resume not found", 404);
    }

    const hasApplications = existing._count.applications > 0;

    await prisma.$transaction(async (tx) => {
      if (hasApplications) {
        // Archive instead of deleting so submitted applications retain their file reference.
        await tx.resume.update({
          where: { id: existing.id },
          data: {
            isArchived: true,
            isDefault: false,
          },
        });
      } else {
        await tx.resume.delete({
          where: { id: existing.id },
        });
      }

      if (existing.isDefault) {
        const nextResume = await tx.resume.findFirst({
          where: {
            jobSeekerId: profile.id,
            isArchived: false,
          },
          orderBy: { updatedAt: "desc" },
        });

        if (nextResume) {
          await tx.resume.update({
            where: { id: nextResume.id },
            data: { isDefault: true },
          });
        }
      }
    });

    if (!hasApplications) {
      await deletePrivateFile(existing.storagePath);
    }
  },

  async getResumeDownload(userId: string, resumeId: string) {
    const profile = await getJobSeekerProfileOrFail(userId);

    const resume = await prisma.resume.findFirst({
      where: {
        id: resumeId,
        jobSeekerId: profile.id,
      },
    });

    if (!resume) {
      throw new AppError("Resume not found", 404);
    }

    return resume;
  },
};

