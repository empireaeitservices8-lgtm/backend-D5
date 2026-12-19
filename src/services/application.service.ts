import { prisma } from "../config/database";
import {
  Prisma,
  type ApplicationStatus,
} from "../generated/prisma/client";
import { AppError } from "../utils/AppError";
import { checkPrivateFileAvailability } from "../utils/storage";
import {
  applyJobSchema,
  jobSeekerApplicationsQuerySchema,
} from "../validators/application.validator";
import { createNotification } from "./notification.service";
import { entitlementService } from "./entitlement.service";

const NON_WITHDRAWABLE_STATUSES: ApplicationStatus[] = [
  "SELECTED",
  "REJECTED",
  "WITHDRAWN",
];

async function getJobSeekerProfileOrFail(userId: string) {
  const profile = await prisma.jobSeekerProfile.findUnique({
    where: { userId },
    select: {
      id: true,
      user: { select: { fullName: true } },
    },
  });

  if (!profile) {
    throw new AppError("Job seeker profile not found", 404);
  }

  return profile;
}

export const applicationService = {
  async applyForJob(userId: string, body: unknown) {
    const payload = applyJobSchema.parse(body);
    const profile = await getJobSeekerProfileOrFail(userId);

    try {
      const created = await prisma.$transaction(async (tx) => {
        const job = await tx.job.findUnique({
          where: { id: payload.jobId },
          include: {
            employer: {
              select: {
                id: true,
                userId: true,
                organizationName: true,
                verificationStatus: true,
                user: { select: { status: true } },
              },
            },
            certifications: {
              select: {
                id: true,
                name: true,
                isRequired: true,
              },
            },
          },
        });

        if (!job) {
          throw new AppError("Job not found", 404);
        }

        if (
          job.status !== "PUBLISHED" ||
          job.vacancies <= 0 ||
          job.employer.user.status !== "ACTIVE" ||
          job.employer.verificationStatus === "REJECTED"
        ) {
          throw new AppError(
            "This job is no longer accepting applications",
            400
          );
        }

        if (
          job.applicationDeadline &&
          job.applicationDeadline.getTime() <= Date.now()
        ) {
          throw new AppError(
            "The application deadline for this job has passed",
            400
          );
        }

        const existingApplication = await tx.jobApplication.findUnique({
          where: {
            jobId_jobSeekerId: {
              jobId: job.id,
              jobSeekerId: profile.id,
            },
          },
          select: { id: true },
        });

        if (existingApplication) {
          throw new AppError("You have already applied for this job", 409);
        }

        if (!payload.resumeId) {
          throw new AppError(
            "Please select or upload a resume before submitting your application.",
            400
          );
        }

        const resume = await tx.resume.findFirst({
          where: {
            id: payload.resumeId,
            jobSeekerId: profile.id,
            isArchived: false,
          },
        });

        if (!resume) {
          throw new AppError(
            "Selected resume was not found or belongs to another account.",
            400
          );
        }

        if (
          !resume.storagePath?.trim() ||
          !resume.fileName?.trim() ||
          resume.fileSize <= 0
        ) {
          throw new AppError(
            "Selected resume file is missing or unavailable. Please upload a valid PDF resume before submitting your application.",
            400
          );
        }

        const resumeAvailability = await checkPrivateFileAvailability(
          resume.storagePath
        );
        if (resumeAvailability === "TEMPORARY_ERROR") {
          throw new AppError(
            "Unable to verify resume storage right now. Please try again in a moment.",
            503
          );
        }
        if (resumeAvailability === "MISSING") {
          throw new AppError(
            "Selected resume file is missing or unavailable. Please upload a valid PDF resume before submitting your application.",
            400
          );
        }

        const resumeSnapshot = {
          resumeId: resume.id,
          resumeNameSnapshot: resume.name,
          resumeFileNameSnapshot: resume.fileName,
          resumeStoragePathSnapshot: resume.storagePath,
          resumeFileSizeSnapshot: resume.fileSize,
        };

        const credentialIds = Array.from(new Set(payload.credentialIds ?? []));
        const hasRequiredCertifications = job.certifications.some(
          (c) => c.isRequired
        );

        if (hasRequiredCertifications && credentialIds.length === 0) {
          throw new AppError(
            "Please select at least one applicable verified professional licence or credential required for this job.",
            400
          );
        }

        const now = new Date();
        const selectedCredentials =
          credentialIds.length > 0
            ? await tx.credentialDocument.findMany({
                where: {
                  id: { in: credentialIds },
                  jobSeekerId: profile.id,
                },
              })
            : [];

        if (selectedCredentials.length !== credentialIds.length) {
          throw new AppError(
            "One or more selected credentials were not found or belong to another account.",
            400
          );
        }

        for (const doc of selectedCredentials) {
          if (doc.status === "REJECTED") {
            throw new AppError(
              `Credential "${doc.title}" was rejected and cannot be submitted.`,
              400
            );
          }
          if (doc.expiryDate && doc.expiryDate.getTime() < now.getTime()) {
            throw new AppError(
              `Credential "${doc.title}" has expired and cannot be submitted.`,
              400
            );
          }
          if (
            !doc.storagePath?.trim() ||
            !doc.fileName?.trim() ||
            doc.fileSize <= 0
          ) {
            throw new AppError(
              `Credential document for "${doc.title}" is missing or unavailable. Please re-upload it before applying.`,
              400
            );
          }

          const credAvailability = await checkPrivateFileAvailability(
            doc.storagePath
          );
          if (credAvailability === "TEMPORARY_ERROR") {
            throw new AppError(
              `Unable to verify credential storage for "${doc.title}" right now. Please try again in a moment.`,
              503
            );
          }
          if (credAvailability === "MISSING") {
            throw new AppError(
              `Credential document for "${doc.title}" is missing or unavailable. Please re-upload it before applying.`,
              400
            );
          }
        }

        if (
          hasRequiredCertifications &&
          !selectedCredentials.some((doc) => doc.status === "VERIFIED")
        ) {
          throw new AppError(
            "At least one verified professional licence or credential is required for this job.",
            400
          );
        }

        await entitlementService.consumeApplicationQuota(tx, userId);

        const application = await tx.jobApplication.create({
          data: {
            jobId: job.id,
            jobSeekerId: profile.id,
            resumeId: resumeSnapshot.resumeId,
            resumeNameSnapshot: resumeSnapshot.resumeNameSnapshot,
            resumeFileNameSnapshot: resumeSnapshot.resumeFileNameSnapshot,
            resumeStoragePathSnapshot: resumeSnapshot.resumeStoragePathSnapshot,
            resumeFileSizeSnapshot: resumeSnapshot.resumeFileSizeSnapshot,
            coverLetter: payload.coverLetter || null,
            status: "SUBMITTED",
            ...(selectedCredentials.length > 0
              ? {
                  credentials: {
                    create: selectedCredentials.map((doc) => ({
                      credentialId: doc.id,
                      credentialTypeSnapshot: doc.type,
                      titleSnapshot: doc.title,
                      issuingAuthoritySnapshot: doc.issuingAuthority,
                      registrationNumberSnapshot: doc.registrationNumber,
                      fileNameSnapshot: doc.fileName,
                      storagePathSnapshot: doc.storagePath,
                      mimeTypeSnapshot: doc.mimeType,
                      fileSizeSnapshot: doc.fileSize,
                      verificationStatusSnapshot: doc.status,
                    })),
                  },
                }
              : {}),
          },
          include: {
            job: {
              select: {
                id: true,
                title: true,
                city: true,
                state: true,
                country: true,
                jobType: true,
                workMode: true,
                employer: {
                  select: {
                    id: true,
                    organizationName: true,
                    logo: true,
                  },
                },
              },
            },
            statusHistory: {
              orderBy: { createdAt: "asc" },
            },
          },
        });

        await tx.jobApplicationStatusHistory.create({
          data: {
            applicationId: application.id,
            status: "SUBMITTED",
            note: "Application submitted by candidate",
            changedByUserId: userId,
          },
        });

        await createNotification(tx, {
          userId: job.employer.userId,
          type: "APPLICATION_SUBMITTED",
          title: "New Job Application Received",
          message: `${profile.user.fullName} applied for ${job.title}.`,
          link: `/employer/applications?applicationId=${application.id}`,
          entityType: "JobApplication",
          entityId: application.id,
        });

        await createNotification(tx, {
          userId,
          type: "APPLICATION_SUBMITTED",
          title: "Application Submitted",
          message: `Your application for ${job.title} at ${job.employer.organizationName} has been submitted.`,
          link: `/job-seeker/applications`,
          entityType: "JobApplication",
          entityId: application.id,
        });

        return application;
      });

      return this.getApplicationById(userId, created.id);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new AppError(
          "You have already applied for this job",
          409
        );
      }
      throw error;
    }
  },

  async listApplications(userId: string, query: unknown) {
    const { search, status, sort, page, limit } =
      jobSeekerApplicationsQuerySchema.parse(query);
    const profile = await getJobSeekerProfileOrFail(userId);

    const where: Prisma.JobApplicationWhereInput = {
      jobSeekerId: profile.id,
      ...(status ? { status } : {}),
      ...(search
        ? {
            job: {
              OR: [
                { title: { contains: search } },
                { specialty: { contains: search } },
                { city: { contains: search } },
                { state: { contains: search } },
                { employer: { organizationName: { contains: search } } },
              ],
            },
          }
        : {}),
    };

    const orderBy: Prisma.JobApplicationOrderByWithRelationInput[] =
      sort === "OLDEST"
        ? [{ appliedAt: "asc" }]
        : sort === "UPDATED"
          ? [{ updatedAt: "desc" }]
          : [{ appliedAt: "desc" }];

    const [items, total, groupedCounts] = await Promise.all([
      prisma.jobApplication.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          jobId: true,
          resumeId: true,
          resumeNameSnapshot: true,
          resumeFileNameSnapshot: true,
          resumeFileSizeSnapshot: true,
          coverLetter: true,
          status: true,
          appliedAt: true,
          updatedAt: true,
          job: {
            select: {
              id: true,
              title: true,
              specialty: true,
              city: true,
              state: true,
              country: true,
              jobType: true,
              workMode: true,
              status: true,
              employer: {
                select: {
                  id: true,
                  organizationName: true,
                  logo: true,
                  verificationStatus: true,
                },
              },
            },
          },
          statusHistory: {
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              status: true,
              note: true,
              createdAt: true,
            },
          },
          credentials: {
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              credentialId: true,
              credentialTypeSnapshot: true,
              titleSnapshot: true,
              issuingAuthoritySnapshot: true,
              registrationNumberSnapshot: true,
              fileNameSnapshot: true,
              verificationStatusSnapshot: true,
            },
          },
          interviews: {
            orderBy: { scheduledAt: "desc" },
            select: {
              id: true,
              mode: true,
              scheduledAt: true,
              durationMinutes: true,
              location: true,
              meetingLink: true,
              instructions: true,
              status: true,
            },
          },
        },
      }),
      prisma.jobApplication.count({ where }),
      prisma.jobApplication.groupBy({
        by: ["status"],
        where: { jobSeekerId: profile.id },
        orderBy: { status: "asc" },
        _count: { _all: true },
      }),
    ]);

    const statusCounts: Record<string, number> = {
      SUBMITTED: 0,
      UNDER_REVIEW: 0,
      SHORTLISTED: 0,
      INTERVIEW_SCHEDULED: 0,
      SELECTED: 0,
      REJECTED: 0,
      WITHDRAWN: 0,
    };

    let totalAll = 0;
    for (const row of groupedCounts) {
      const countValue =
        typeof row._count === "object" && row._count !== null
          ? (row._count._all ?? 0)
          : 0;
      statusCounts[row.status] = countValue;
      totalAll += countValue;
    }

    return {
      items: items.map((app) => ({
        id: app.id,
        jobId: app.jobId,
        jobTitle: app.job.title,
        specialty: app.job.specialty,
        jobType: app.job.jobType,
        workMode: app.job.workMode,
        jobStatus: app.job.status,
        employerId: app.job.employer.id,
        employerName: app.job.employer.organizationName,
        employerLogo: app.job.employer.logo ?? "",
        isEmployerVerified:
          app.job.employer.verificationStatus === "VERIFIED",
        location: [app.job.city, app.job.state, app.job.country]
          .filter(Boolean)
          .join(", "),
        coverLetter: app.coverLetter ?? "",
        resumeId: app.resumeId ?? undefined,
        resumeName: app.resumeNameSnapshot ?? undefined,
        resumeFileName: app.resumeFileNameSnapshot ?? undefined,
        resumeFileSize: app.resumeFileSizeSnapshot ?? undefined,
        resumeDownloadUrl: app.resumeFileNameSnapshot
          ? `/api/v1/job-seeker/applications/${app.id}/resume`
          : undefined,
        submittedCredentials: app.credentials.map((c) => ({
          id: c.id,
          credentialId: c.credentialId ?? undefined,
          type: c.credentialTypeSnapshot,
          title: c.titleSnapshot,
          issuingAuthority: c.issuingAuthoritySnapshot,
          registrationNumber: c.registrationNumberSnapshot,
          fileName: c.fileNameSnapshot,
          verificationStatus: c.verificationStatusSnapshot,
        })),
        status: app.status,
        appliedAt: app.appliedAt.toISOString(),
        updatedAt: app.updatedAt.toISOString(),
        statusHistory: app.statusHistory.map((h) => ({
          id: h.id,
          status: h.status,
          note: h.note ?? "",
          createdAt: h.createdAt.toISOString(),
        })),
        interviews: app.interviews.map((i) => ({
          id: i.id,
          mode: i.mode,
          scheduledAt: i.scheduledAt.toISOString(),
          durationMinutes: i.durationMinutes,
          location: i.location ?? "",
          meetingLink: i.meetingLink ?? "",
          instructions: i.instructions ?? "",
          status: i.status,
        })),
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      statistics: {
        total: totalAll,
        ...statusCounts,
      },
    };
  },

  async getApplicationById(userId: string, applicationId: string) {
    const profile = await getJobSeekerProfileOrFail(userId);

    const app = await prisma.jobApplication.findFirst({
      where: {
        id: applicationId,
        jobSeekerId: profile.id,
      },
      select: {
        id: true,
        jobId: true,
        resumeId: true,
        resumeNameSnapshot: true,
        resumeFileNameSnapshot: true,
        resumeFileSizeSnapshot: true,
        coverLetter: true,
        status: true,
        appliedAt: true,
        updatedAt: true,
        job: {
          select: {
            id: true,
            title: true,
            specialty: true,
            city: true,
            state: true,
            country: true,
            jobType: true,
            workMode: true,
            status: true,
            employer: {
              select: {
                id: true,
                organizationName: true,
                logo: true,
                verificationStatus: true,
              },
            },
          },
        },
        statusHistory: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            status: true,
            note: true,
            createdAt: true,
          },
        },
        credentials: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            credentialId: true,
            credentialTypeSnapshot: true,
            titleSnapshot: true,
            issuingAuthoritySnapshot: true,
            registrationNumberSnapshot: true,
            fileNameSnapshot: true,
            verificationStatusSnapshot: true,
          },
        },
        interviews: {
          orderBy: { scheduledAt: "desc" },
          select: {
            id: true,
            mode: true,
            scheduledAt: true,
            durationMinutes: true,
            location: true,
            meetingLink: true,
            instructions: true,
            status: true,
          },
        },
      },
    });

    if (!app) {
      throw new AppError("Application not found", 404);
    }

    return {
      id: app.id,
      jobId: app.jobId,
      jobTitle: app.job.title,
      specialty: app.job.specialty,
      jobType: app.job.jobType,
      workMode: app.job.workMode,
      jobStatus: app.job.status,
      employerId: app.job.employer.id,
      employerName: app.job.employer.organizationName,
      employerLogo: app.job.employer.logo ?? "",
      isEmployerVerified:
        app.job.employer.verificationStatus === "VERIFIED",
      location: [app.job.city, app.job.state, app.job.country]
        .filter(Boolean)
        .join(", "),
      coverLetter: app.coverLetter ?? "",
      resumeId: app.resumeId ?? undefined,
      resumeName: app.resumeNameSnapshot ?? undefined,
      resumeFileName: app.resumeFileNameSnapshot ?? undefined,
      resumeFileSize: app.resumeFileSizeSnapshot ?? undefined,
      resumeDownloadUrl: app.resumeFileNameSnapshot
        ? `/api/v1/job-seeker/applications/${app.id}/resume`
        : undefined,
      submittedCredentials: app.credentials.map((c) => ({
        id: c.id,
        credentialId: c.credentialId ?? undefined,
        type: c.credentialTypeSnapshot,
        title: c.titleSnapshot,
        issuingAuthority: c.issuingAuthoritySnapshot,
        registrationNumber: c.registrationNumberSnapshot,
        fileName: c.fileNameSnapshot,
        verificationStatus: c.verificationStatusSnapshot,
      })),
      status: app.status,
      appliedAt: app.appliedAt.toISOString(),
      updatedAt: app.updatedAt.toISOString(),
      statusHistory: app.statusHistory.map((h) => ({
        id: h.id,
        status: h.status,
        note: h.note ?? "",
        createdAt: h.createdAt.toISOString(),
      })),
      interviews: app.interviews.map((i) => ({
        id: i.id,
        mode: i.mode,
        scheduledAt: i.scheduledAt.toISOString(),
        durationMinutes: i.durationMinutes,
        location: i.location ?? "",
        meetingLink: i.meetingLink ?? "",
        instructions: i.instructions ?? "",
        status: i.status,
      })),
    };
  },

  async withdrawApplication(userId: string, applicationId: string) {
    const profile = await getJobSeekerProfileOrFail(userId);

    await prisma.$transaction(async (tx) => {
      const app = await tx.jobApplication.findFirst({
        where: {
          id: applicationId,
          jobSeekerId: profile.id,
        },
        include: {
          job: {
            select: {
              title: true,
              employer: { select: { userId: true } },
            },
          },
        },
      });

      if (!app) {
        throw new AppError("Application not found", 404);
      }

      if (NON_WITHDRAWABLE_STATUSES.includes(app.status)) {
        throw new AppError(
          "This application cannot be withdrawn",
          400
        );
      }

      await tx.jobApplication.update({
        where: { id: app.id },
        data: { status: "WITHDRAWN" },
      });

      await tx.jobApplicationStatusHistory.create({
        data: {
          applicationId: app.id,
          status: "WITHDRAWN",
          note: "Application withdrawn by candidate",
          changedByUserId: userId,
        },
      });

      await createNotification(tx, {
        userId: app.job.employer.userId,
        type: "APPLICATION_STATUS_CHANGED",
        title: "Application Withdrawn",
        message: `${profile.user.fullName} withdrew their application for ${app.job.title}.`,
        link: `/employer/applications`,
        entityType: "JobApplication",
        entityId: app.id,
      });
    });

    return this.getApplicationById(userId, applicationId);
  },

  async getAppliedJobIds(userId: string): Promise<string[]> {
    const profile = await getJobSeekerProfileOrFail(userId);
    const rows = await prisma.jobApplication.findMany({
      where: { jobSeekerId: profile.id },
      select: { jobId: true },
    });
    return rows.map((r) => r.jobId);
  },

  async getApplicationResumeSnapshot(userId: string, applicationId: string) {
    const profile = await getJobSeekerProfileOrFail(userId);

    const app = await prisma.jobApplication.findFirst({
      where: {
        id: applicationId,
        jobSeekerId: profile.id,
      },
      select: {
        resumeStoragePathSnapshot: true,
        resumeFileNameSnapshot: true,
        resume: {
          select: {
            storagePath: true,
            fileName: true,
            mimeType: true,
          },
        },
      },
    });

    if (!app) {
      throw new AppError("Application not found", 404);
    }

    const storagePath =
      app.resumeStoragePathSnapshot || app.resume?.storagePath;
    const fileName =
      app.resumeFileNameSnapshot || app.resume?.fileName || "resume.pdf";

    if (!storagePath) {
      throw new AppError("No resume attached to this application", 404);
    }

    return {
      storagePath,
      fileName,
      mimeType: app.resume?.mimeType || "application/pdf",
    };
  },
};

