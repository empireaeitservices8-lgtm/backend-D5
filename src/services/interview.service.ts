import { prisma } from "../config/database";
import type { Prisma } from "../generated/prisma/client";
import { AppError } from "../utils/AppError";
import {
  cancelInterviewSchema,
  createInterviewSchema,
  interviewQuerySchema,
  rescheduleInterviewSchema,
} from "../validators/interview.validator";
import { createNotification } from "./notification.service";

async function getEmployerOrFail(userId: string) {
  const employer = await prisma.employerProfile.findUnique({
    where: { userId },
    select: { id: true, organizationName: true },
  });

  if (!employer) {
    throw new AppError("Employer profile not found", 404);
  }

  return employer;
}

export const interviewService = {
  async listInterviews(userId: string, query: unknown) {
    const { scope, status, jobId, page, limit } =
      interviewQuerySchema.parse(query);
    const employer = await getEmployerOrFail(userId);
    const now = new Date();

    const where: Prisma.InterviewWhereInput = {
      employerId: employer.id,
      ...(status ? { status } : {}),
      ...(jobId ? { application: { jobId } } : {}),
      ...(scope === "UPCOMING"
        ? {
            scheduledAt: { gte: now },
            status: { in: ["SCHEDULED", "RESCHEDULED"] },
          }
        : scope === "HISTORY"
          ? {
              OR: [
                { scheduledAt: { lt: now } },
                { status: { in: ["COMPLETED", "CANCELLED"] } },
              ],
            }
          : {}),
    };

    const [items, total] = await Promise.all([
      prisma.interview.findMany({
        where,
        orderBy: {
          scheduledAt: scope === "HISTORY" ? "desc" : "asc",
        },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          application: {
            select: {
              id: true,
              status: true,
              job: {
                select: {
                  id: true,
                  title: true,
                  specialty: true,
                },
              },
            },
          },
          jobSeeker: {
            select: {
              id: true,
              designation: true,
              user: {
                select: {
                  fullName: true,
                  email: true,
                  phone: true,
                },
              },
            },
          },
        },
      }),
      prisma.interview.count({ where }),
    ]);

    return {
      items: items.map((item) => ({
        id: item.id,
        applicationId: item.applicationId,
        applicationStatus: item.application.status,
        jobId: item.application.job.id,
        jobTitle: item.application.job.title,
        jobSpecialty: item.application.job.specialty,
        candidateId: item.jobSeeker.id,
        candidateName: item.jobSeeker.user.fullName,
        candidateEmail: item.jobSeeker.user.email,
        candidateDesignation: item.jobSeeker.designation ?? "",
        mode: item.mode,
        scheduledAt: item.scheduledAt.toISOString(),
        durationMinutes: item.durationMinutes,
        location: item.location ?? "",
        meetingLink: item.meetingLink ?? "",
        instructions: item.instructions ?? "",
        status: item.status,
        cancelReason: item.cancelReason ?? "",
        createdAt: item.createdAt.toISOString(),
        updatedAt: item.updatedAt.toISOString(),
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async scheduleInterview(userId: string, body: unknown) {
    const payload = createInterviewSchema.parse(body);
    const employer = await getEmployerOrFail(userId);

    const created = await prisma.$transaction(async (tx) => {
      const app = await tx.jobApplication.findFirst({
        where: {
          id: payload.applicationId,
          job: { employerId: employer.id },
        },
        include: {
          job: { select: { title: true } },
          jobSeeker: { select: { id: true, userId: true } },
        },
      });

      if (!app) {
        throw new AppError("Application not found", 404);
      }

      if (["REJECTED", "WITHDRAWN", "SELECTED"].includes(app.status)) {
        throw new AppError(
          "Cannot schedule an interview for this application status",
          400
        );
      }

      const interview = await tx.interview.create({
        data: {
          applicationId: app.id,
          employerId: employer.id,
          jobSeekerId: app.jobSeeker.id,
          mode: payload.mode,
          scheduledAt: new Date(payload.scheduledAt),
          durationMinutes: payload.durationMinutes,
          location: payload.location || null,
          meetingLink: payload.meetingLink || null,
          instructions: payload.instructions || null,
          status: "SCHEDULED",
        },
      });

      if (app.status !== "INTERVIEW_SCHEDULED") {
        await tx.jobApplication.update({
          where: { id: app.id },
          data: { status: "INTERVIEW_SCHEDULED" },
        });

        await tx.jobApplicationStatusHistory.create({
          data: {
            applicationId: app.id,
            status: "INTERVIEW_SCHEDULED",
            note: `Interview scheduled (${payload.mode.replaceAll("_", " ")})`,
            changedByUserId: userId,
          },
        });
      }

      await createNotification(tx, {
        userId: app.jobSeeker.userId,
        type: "INTERVIEW_SCHEDULED",
        title: "Interview Scheduled",
        message: `${employer.organizationName} scheduled an interview for ${app.job.title}.`,
        link: "/job-seeker/applications",
        entityType: "Interview",
        entityId: interview.id,
      });

      return interview;
    });

    return created;
  },

  async rescheduleInterview(
    userId: string,
    interviewId: string,
    body: unknown
  ) {
    const payload = rescheduleInterviewSchema.parse(body);
    const employer = await getEmployerOrFail(userId);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.interview.findFirst({
        where: { id: interviewId, employerId: employer.id },
        include: {
          application: { include: { job: { select: { title: true } } } },
          jobSeeker: { select: { userId: true } },
        },
      });

      if (!existing) {
        throw new AppError("Interview not found", 404);
      }

      if (["COMPLETED", "CANCELLED"].includes(existing.status)) {
        throw new AppError("Cannot modify a completed or cancelled interview", 400);
      }

      const nextMode = payload.mode ?? existing.mode;
      const nextLocation =
        payload.location !== undefined ? payload.location : existing.location;
      const nextLink =
        payload.meetingLink !== undefined
          ? payload.meetingLink
          : existing.meetingLink;

      if (nextMode === "ONLINE" && !nextLink?.trim()) {
        throw new AppError(
          "Meeting link is required for online interviews",
          400
        );
      }
      if (nextMode === "IN_PERSON" && !nextLocation?.trim()) {
        throw new AppError(
          "Location is required for in-person interviews",
          400
        );
      }

      const interview = await tx.interview.update({
        where: { id: existing.id },
        data: {
          mode: nextMode,
          ...(payload.scheduledAt
            ? {
                scheduledAt: new Date(payload.scheduledAt),
                status: "RESCHEDULED",
              }
            : {}),
          ...(payload.durationMinutes !== undefined
            ? { durationMinutes: payload.durationMinutes }
            : {}),
          location: nextLocation || null,
          meetingLink: nextLink || null,
          ...(payload.instructions !== undefined
            ? { instructions: payload.instructions || null }
            : {}),
        },
      });

      await createNotification(tx, {
        userId: existing.jobSeeker.userId,
        type: "INTERVIEW_UPDATED",
        title: "Interview Updated",
        message: `${employer.organizationName} updated interview details for ${existing.application.job.title}.`,
        link: "/job-seeker/applications",
        entityType: "Interview",
        entityId: interview.id,
      });

      return interview;
    });

    return updated;
  },

  async completeInterview(userId: string, interviewId: string) {
    const employer = await getEmployerOrFail(userId);
    const existing = await prisma.interview.findFirst({
      where: { id: interviewId, employerId: employer.id },
    });
    if (!existing) throw new AppError("Interview not found", 404);
    if (existing.status === "CANCELLED") {
      throw new AppError("Cancelled interview cannot be completed", 400);
    }

    return prisma.interview.update({
      where: { id: existing.id },
      data: { status: "COMPLETED" },
    });
  },

  async cancelInterview(userId: string, interviewId: string, body: unknown) {
    const { cancelReason } = cancelInterviewSchema.parse(body);
    const employer = await getEmployerOrFail(userId);

    return prisma.$transaction(async (tx) => {
      const existing = await tx.interview.findFirst({
        where: { id: interviewId, employerId: employer.id },
        include: {
          application: { include: { job: { select: { title: true } } } },
          jobSeeker: { select: { userId: true } },
        },
      });

      if (!existing) throw new AppError("Interview not found", 404);
      if (existing.status === "COMPLETED") {
        throw new AppError("Completed interview cannot be cancelled", 400);
      }

      const cancelled = await tx.interview.update({
        where: { id: existing.id },
        data: {
          status: "CANCELLED",
          cancelReason: cancelReason || null,
        },
      });

      await createNotification(tx, {
        userId: existing.jobSeeker.userId,
        type: "INTERVIEW_UPDATED",
        title: "Interview Cancelled",
        message: `${employer.organizationName} cancelled the interview for ${existing.application.job.title}.`,
        link: "/job-seeker/applications",
        entityType: "Interview",
        entityId: cancelled.id,
      });

      return cancelled;
    });
  },
};

