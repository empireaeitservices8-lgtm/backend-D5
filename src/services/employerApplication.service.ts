import { prisma } from "../config/database";
import {
  Prisma,
  type ApplicationStatus,
} from "../generated/prisma/client";
import { AppError } from "../utils/AppError";
import {
  employerApplicationsQuerySchema,
  updateApplicationStatusSchema,
  updateEmployerNotesSchema,
} from "../validators/employerApplication.validator";
import { createNotification } from "./notification.service";

const ALLOWED_TRANSITIONS: Record<ApplicationStatus, ApplicationStatus[]> = {
  SUBMITTED: ["UNDER_REVIEW", "SHORTLISTED", "INTERVIEW_SCHEDULED", "REJECTED"],
  UNDER_REVIEW: ["SHORTLISTED", "INTERVIEW_SCHEDULED", "SELECTED", "REJECTED"],
  SHORTLISTED: ["INTERVIEW_SCHEDULED", "SELECTED", "REJECTED"],
  INTERVIEW_SCHEDULED: ["SHORTLISTED", "SELECTED", "REJECTED"],
  SELECTED: [],
  REJECTED: [],
  WITHDRAWN: [],
};

async function getEmployerProfileOrFail(userId: string) {
  const employer = await prisma.employerProfile.findUnique({
    where: { userId },
    select: { id: true, organizationName: true },
  });

  if (!employer) {
    throw new AppError("Employer profile not found", 404);
  }

  return employer;
}

export const employerApplicationService = {
  async listApplications(userId: string, query: unknown) {
    const { jobId, status, search, sort, page, limit } =
      employerApplicationsQuerySchema.parse(query);
    const employer = await getEmployerProfileOrFail(userId);

    const where: Prisma.JobApplicationWhereInput = {
      job: {
        employerId: employer.id,
        ...(jobId ? { id: jobId } : {}),
      },
      ...(status ? { status } : {}),
      ...(search
        ? {
            OR: [
              { job: { title: { contains: search } } },
              {
                jobSeeker: {
                  user: {
                    OR: [
                      { fullName: { contains: search } },
                      { email: { contains: search } },
                    ],
                  },
                },
              },
              { jobSeeker: { designation: { contains: search } } },
              { jobSeeker: { specialty: { contains: search } } },
            ],
          }
        : {}),
    };

    const orderBy: Prisma.JobApplicationOrderByWithRelationInput[] =
      sort === "OLDEST"
        ? [{ appliedAt: "asc" }]
        : sort === "UPDATED"
          ? [{ updatedAt: "desc" }]
          : [{ appliedAt: "desc" }];

    const [items, total, grouped] = await Promise.all([
      prisma.jobApplication.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
        include: {
          job: {
            select: {
              id: true,
              title: true,
              specialty: true,
              city: true,
              state: true,
              jobType: true,
            },
          },
          jobSeeker: {
            select: {
              id: true,
              userId: true,
              profileImage: true,
              designation: true,
              specialty: true,
              experienceYears: true,
              city: true,
              state: true,
              verificationStatus: true,
              user: {
                select: {
                  fullName: true,
                  email: true,
                  phone: true,
                },
              },
              skills: { select: { name: true } },
            },
          },
          interviews: {
            orderBy: { scheduledAt: "desc" },
            take: 1,
          },
        },
      }),
      prisma.jobApplication.count({ where }),
      prisma.jobApplication.groupBy({
        by: ["status"],
        where: { job: { employerId: employer.id } },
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
    for (const row of grouped) {
      const countVal =
        typeof row._count === "object" && row._count !== null
          ? (row._count._all ?? 0)
          : 0;
      statusCounts[row.status] = countVal;
      totalAll += countVal;
    }

    return {
      items: items.map((app) => ({
        id: app.id,
        jobId: app.jobId,
        jobTitle: app.job.title,
        jobSpecialty: app.job.specialty,
        jobLocation: [app.job.city, app.job.state].filter(Boolean).join(", "),
        jobType: app.job.jobType,
        status: app.status,
        appliedAt: app.appliedAt.toISOString(),
        updatedAt: app.updatedAt.toISOString(),
        coverLetter: app.coverLetter ?? "",
        employerNotes: app.employerNotes ?? "",
        resumeName: app.resumeNameSnapshot ?? undefined,
        resumeFileName: app.resumeFileNameSnapshot ?? undefined,
        resumeDownloadUrl: app.resumeFileNameSnapshot
          ? `/api/v1/employer/applications/${app.id}/resume`
          : undefined,
        candidate: {
          id: app.jobSeeker.id,
          userId: app.jobSeeker.userId,
          fullName: app.jobSeeker.user.fullName,
          email: app.jobSeeker.user.email,
          phone: app.jobSeeker.user.phone ?? "",
          profileImage: app.jobSeeker.profileImage ?? "",
          designation: app.jobSeeker.designation ?? "",
          specialty: app.jobSeeker.specialty ?? "",
          experienceYears: app.jobSeeker.experienceYears,
          location: [app.jobSeeker.city, app.jobSeeker.state]
            .filter(Boolean)
            .join(", "),
          isVerified: app.jobSeeker.verificationStatus === "VERIFIED",
          skills: app.jobSeeker.skills.map((s) => s.name),
        },
        latestInterview: app.interviews[0]
          ? {
              id: app.interviews[0].id,
              mode: app.interviews[0].mode,
              scheduledAt: app.interviews[0].scheduledAt.toISOString(),
              status: app.interviews[0].status,
            }
          : null,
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
    const employer = await getEmployerProfileOrFail(userId);

    const app = await prisma.jobApplication.findFirst({
      where: {
        id: applicationId,
        job: { employerId: employer.id },
      },
      include: {
        job: {
          select: {
            id: true,
            title: true,
            specialty: true,
            department: true,
            city: true,
            state: true,
            country: true,
            jobType: true,
            workMode: true,
          },
        },
        jobSeeker: {
          include: {
            user: {
              select: {
                fullName: true,
                email: true,
                phone: true,
              },
            },
            education: { orderBy: { graduationYear: "desc" } },
            workExperience: { orderBy: { startDate: "desc" } },
            skills: true,
            certifications: true,
            registrations: true,
            languages: true,
            credentials: {
              where: { status: "VERIFIED" },
              select: {
                id: true,
                type: true,
                title: true,
                issuingAuthority: true,
                registrationNumber: true,
                issueDate: true,
                expiryDate: true,
                verifiedAt: true,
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
        },
        interviews: {
          orderBy: { scheduledAt: "desc" },
        },
      },
    });

    if (!app) {
      throw new AppError("Application not found", 404);
    }

    return {
      id: app.id,
      jobId: app.jobId,
      job: {
        ...app.job,
        location: [app.job.city, app.job.state, app.job.country]
          .filter(Boolean)
          .join(", "),
      },
      status: app.status,
      allowedNextStatuses: ALLOWED_TRANSITIONS[app.status],
      coverLetter: app.coverLetter ?? "",
      employerNotes: app.employerNotes ?? "",
      resumeName: app.resumeNameSnapshot ?? undefined,
      resumeFileName: app.resumeFileNameSnapshot ?? undefined,
      resumeFileSize: app.resumeFileSizeSnapshot ?? undefined,
      resumeDownloadUrl: app.resumeFileNameSnapshot
        ? `/api/v1/employer/applications/${app.id}/resume`
        : undefined,
      submittedCredentials: app.credentials.map((c) => ({
        id: c.id,
        credentialId: c.credentialId ?? undefined,
        type: c.credentialTypeSnapshot,
        title: c.titleSnapshot,
        issuingAuthority: c.issuingAuthoritySnapshot,
        registrationNumber: c.registrationNumberSnapshot,
        fileName: c.fileNameSnapshot,
        fileSize: c.fileSizeSnapshot,
        verificationStatus: c.verificationStatusSnapshot,
        downloadUrl: `/api/v1/employer/applications/${app.id}/credentials/${c.id}/download`,
      })),
      appliedAt: app.appliedAt.toISOString(),
      updatedAt: app.updatedAt.toISOString(),
      candidate: {
        id: app.jobSeeker.id,
        userId: app.jobSeeker.userId,
        fullName: app.jobSeeker.user.fullName,
        email: app.jobSeeker.user.email,
        phone: app.jobSeeker.user.phone ?? "",
        profileImage: app.jobSeeker.profileImage ?? "",
        designation: app.jobSeeker.designation ?? "",
        specialty: app.jobSeeker.specialty ?? "",
        professionalSummary: app.jobSeeker.professionalSummary ?? "",
        experienceYears: app.jobSeeker.experienceYears,
        location: [
          app.jobSeeker.city,
          app.jobSeeker.state,
          app.jobSeeker.country,
        ]
          .filter(Boolean)
          .join(", "),
        availability: app.jobSeeker.availability ?? "",
        isVerified: app.jobSeeker.verificationStatus === "VERIFIED",
        verificationStatus: app.jobSeeker.verificationStatus,
        education: app.jobSeeker.education,
        workExperience: app.jobSeeker.workExperience,
        skills: app.jobSeeker.skills.map((s) => s.name),
        certifications: app.jobSeeker.certifications,
        registrations: app.jobSeeker.registrations,
        languages: app.jobSeeker.languages,
        verifiedCredentials: app.jobSeeker.credentials.map((c) => ({
          ...c,
          downloadUrl: `/api/v1/employer/applications/${app.id}/credentials/${c.id}/download`,
        })),
      },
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
        cancelReason: i.cancelReason ?? "",
      })),
    };
  },

  async updateStatus(userId: string, applicationId: string, body: unknown) {
    const payload = updateApplicationStatusSchema.parse(body);
    const employer = await getEmployerProfileOrFail(userId);

    await prisma.$transaction(async (tx) => {
      const app = await tx.jobApplication.findFirst({
        where: {
          id: applicationId,
          job: { employerId: employer.id },
        },
        include: {
          job: { select: { title: true } },
          jobSeeker: { select: { userId: true } },
        },
      });

      if (!app) {
        throw new AppError("Application not found", 404);
      }

      const allowed = ALLOWED_TRANSITIONS[app.status];
      if (!allowed.includes(payload.status)) {
        throw new AppError(
          `Cannot transition application from ${app.status} to ${payload.status}`,
          400
        );
      }

      await tx.jobApplication.update({
        where: { id: app.id },
        data: {
          status: payload.status,
          ...(payload.employerNotes !== undefined
            ? { employerNotes: payload.employerNotes || null }
            : {}),
        },
      });

      await tx.jobApplicationStatusHistory.create({
        data: {
          applicationId: app.id,
          status: payload.status,
          note: payload.note ?? null,
          changedByUserId: userId,
        },
      });

      await createNotification(tx, {
        userId: app.jobSeeker.userId,
        type: "APPLICATION_STATUS_CHANGED",
        title: "Application Status Updated",
        message: `Your application for ${app.job.title} at ${employer.organizationName} is now ${payload.status.replaceAll("_", " ")}.`,
        link: "/job-seeker/applications",
        entityType: "JobApplication",
        entityId: app.id,
      });
    });

    return this.getApplicationById(userId, applicationId);
  },

  async updateNotes(userId: string, applicationId: string, body: unknown) {
    const { employerNotes } = updateEmployerNotesSchema.parse(body);
    const employer = await getEmployerProfileOrFail(userId);

    const existing = await prisma.jobApplication.findFirst({
      where: {
        id: applicationId,
        job: { employerId: employer.id },
      },
      select: { id: true },
    });

    if (!existing) {
      throw new AppError("Application not found", 404);
    }

    await prisma.jobApplication.update({
      where: { id: existing.id },
      data: { employerNotes: employerNotes || null },
    });

    return this.getApplicationById(userId, applicationId);
  },

  async getCandidateResumeSnapshot(userId: string, applicationId: string) {
    const employer = await getEmployerProfileOrFail(userId);

    const app = await prisma.jobApplication.findFirst({
      where: {
        id: applicationId,
        job: { employerId: employer.id },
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

  async getCandidateCredentialDocument(
    userId: string,
    applicationId: string,
    documentId: string
  ) {
    const employer = await getEmployerProfileOrFail(userId);

    const app = await prisma.jobApplication.findFirst({
      where: {
        id: applicationId,
        job: { employerId: employer.id },
      },
      select: {
        id: true,
        jobSeekerId: true,
        credentials: {
          where: {
            OR: [{ id: documentId }, { credentialId: documentId }],
          },
          take: 1,
        },
      },
    });

    if (!app) {
      throw new AppError("Application not found", 404);
    }

    const attached = app.credentials[0];
    if (attached) {
      return {
        storagePath: attached.storagePathSnapshot,
        fileName: attached.fileNameSnapshot,
        mimeType: attached.mimeTypeSnapshot || "application/pdf",
      };
    }

    // Fallback: allow authorized employers to view verified credential documents of their applicants
    const verifiedDoc = await prisma.credentialDocument.findFirst({
      where: {
        id: documentId,
        jobSeekerId: app.jobSeekerId,
        status: "VERIFIED",
      },
      select: {
        storagePath: true,
        fileName: true,
        mimeType: true,
      },
    });

    if (!verifiedDoc) {
      throw new AppError("Applicant credential document not found", 404);
    }

    return {
      storagePath: verifiedDoc.storagePath,
      fileName: verifiedDoc.fileName,
      mimeType: verifiedDoc.mimeType || "application/pdf",
    };
  },
};

