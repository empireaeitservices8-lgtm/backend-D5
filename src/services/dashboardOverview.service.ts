import { prisma } from "../config/database";
import { AppError } from "../utils/AppError";
import { entitlementService } from "./entitlement.service";
import { profileService } from "./profile.service";

export const dashboardOverviewService = {
  async getJobSeekerOverview(userId: string) {
    const profile = await prisma.jobSeekerProfile.findUnique({
      where: { userId },
      select: {
        id: true,
        verificationStatus: true,
        specialty: true,
        user: { select: { fullName: true } },
      },
    });

    if (!profile) {
      throw new AppError("Job seeker profile not found", 404);
    }

    const [fullProfile, entitlements] = await Promise.all([
      profileService.getProfile(userId),
      entitlementService.getEffectiveEntitlements(userId),
    ]);
    const now = new Date();

    const [
      totalApplications,
      underReviewApplications,
      shortlistedApplications,
      upcomingInterviews,
      totalInterviews,
      savedJobsCount,
      pendingInvitationsCount,
      unreadNotificationsCount,
      upcomingEventsCount,
      resumesCount,
      defaultResumeCount,
      verifiedCredentialsCount,
      pendingCredentialsCount,
      participantRows,
      recentApplications,
      recentNotifications,
      recommendedJobs,
    ] = await Promise.all([
      prisma.jobApplication.count({
        where: { jobSeekerId: profile.id },
      }),
      prisma.jobApplication.count({
        where: { jobSeekerId: profile.id, status: "UNDER_REVIEW" },
      }),
      prisma.jobApplication.count({
        where: { jobSeekerId: profile.id, status: "SHORTLISTED" },
      }),
      prisma.interview.count({
        where: {
          jobSeekerId: profile.id,
          scheduledAt: { gte: now },
          status: { in: ["SCHEDULED", "RESCHEDULED"] },
        },
      }),
      prisma.interview.count({
        where: { jobSeekerId: profile.id },
      }),
      prisma.savedJob.count({
        where: { jobSeekerId: profile.id },
      }),
      prisma.jobInvitation.count({
        where: {
          jobSeekerId: profile.id,
          status: "PENDING",
          expiresAt: { gt: now },
        },
      }),
      prisma.notification.count({
        where: { userId, isRead: false },
      }),
      prisma.eventRegistration.count({
        where: {
          userId,
          status: "REGISTERED",
          event: { startDate: { gte: now } },
        },
      }),
      prisma.resume.count({
        where: { jobSeekerId: profile.id, isArchived: false },
      }),
      prisma.resume.count({
        where: { jobSeekerId: profile.id, isArchived: false, isDefault: true },
      }),
      prisma.credentialDocument.count({
        where: { jobSeekerId: profile.id, status: "VERIFIED" },
      }),
      prisma.credentialDocument.count({
        where: {
          jobSeekerId: profile.id,
          status: { in: ["PENDING", "UNDER_REVIEW"] },
        },
      }),
      prisma.conversationParticipant.findMany({
        where: { userId },
        select: { conversationId: true, lastReadAt: true },
      }),
      prisma.jobApplication.findMany({
        where: { jobSeekerId: profile.id },
        orderBy: { appliedAt: "desc" },
        take: 5,
        select: {
          id: true,
          jobId: true,
          status: true,
          appliedAt: true,
          job: {
            select: {
              title: true,
              city: true,
              state: true,
              employer: { select: { organizationName: true } },
            },
          },
        },
      }),
      prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: 5,
      }),
      prisma.job.findMany({
        where: {
          status: "PUBLISHED",
          vacancies: { gt: 0 },
          employer: {
            verificationStatus: { not: "REJECTED" },
            user: { status: "ACTIVE" },
          },
          OR: [
            { applicationDeadline: null },
            { applicationDeadline: { gt: now } },
          ],
          ...(profile.specialty
            ? { specialty: { contains: profile.specialty } }
            : {}),
        },
        orderBy: [{ isFeatured: "desc" }, { publishedAt: "desc" }],
        take: 4,
        include: {
          employer: {
            select: {
              organizationName: true,
              verificationStatus: true,
            },
          },
        },
      }),
    ]);

    let unreadMessagesCount = 0;
    if (participantRows.length > 0) {
      const counts = await Promise.all(
        participantRows.map((p) =>
          prisma.message.count({
            where: {
              conversationId: p.conversationId,
              senderUserId: { not: userId },
              ...(p.lastReadAt
                ? { createdAt: { gt: p.lastReadAt } }
                : {}),
            },
          })
        )
      );
      unreadMessagesCount = counts.reduce((sum, c) => sum + c, 0);
    }

    return {
      firstName:
        profile.user.fullName.trim().split(/\s+/)[0] || "Professional",
      profileCompletion: fullProfile.profileCompletion,
      verificationStatus: profile.verificationStatus,
      membership: {
        hasActivePlan: entitlements.hasActivePlan,
        planName: entitlements.planName,
        planCode: entitlements.planCode,
        endsAt: entitlements.endsAt,
        applicationLimit: entitlements.applicationLimit,
        applicationsUsed: entitlements.applicationsUsed,
        applicationsRemaining: entitlements.applicationsRemaining,
        isUnlimitedApplications: entitlements.isUnlimitedApplications,
      },
      resumeStatus: {
        uploadedCount: resumesCount,
        hasResume: resumesCount > 0,
        hasDefaultResume: defaultResumeCount > 0,
      },
      credentialSummary: {
        verificationStatus: profile.verificationStatus,
        verifiedCount: verifiedCredentialsCount,
        pendingCount: pendingCredentialsCount,
      },
      stats: {
        totalApplications,
        underReviewApplications,
        shortlistedApplications,
        upcomingInterviews,
        totalInterviews,
        savedJobsCount,
        pendingInvitationsCount,
        unreadMessagesCount,
        unreadNotificationsCount,
        upcomingEventsCount,
      },
      recentApplications: recentApplications.map((a) => ({
        id: a.id,
        jobId: a.jobId,
        jobTitle: a.job.title,
        employerName: a.job.employer.organizationName,
        location: [a.job.city, a.job.state].filter(Boolean).join(", "),
        status: a.status,
        appliedAt: a.appliedAt.toISOString(),
      })),
      recentNotifications: recentNotifications.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        message: n.message,
        link: n.link,
        isRead: n.isRead,
        createdAt: n.createdAt.toISOString(),
      })),
      recommendedJobs: recommendedJobs.map((j) => ({
        id: j.id,
        title: j.title,
        employerName: j.employer.organizationName,
        isVerified: j.employer.verificationStatus === "VERIFIED",
        location: [j.city, j.state, j.country].filter(Boolean).join(", "),
        jobType: j.jobType,
        workMode: j.workMode,
        specialty: j.specialty,
      })),
    };
  },

  async getEmployerOverview(userId: string) {
    const employer = await prisma.employerProfile.findUnique({
      where: { userId },
      select: {
        id: true,
        organizationName: true,
        verificationStatus: true,
        user: { select: { fullName: true } },
      },
    });

    if (!employer) {
      throw new AppError("Employer profile not found", 404);
    }

    const now = new Date();
    const twentyEightDaysAgo = new Date(now.getTime() - 28 * 86400_000);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 86400_000);

    const [
      entitlements,
      jobCounts,
      appCounts,
      upcomingInterviews,
      totalInterviews,
      unreadNotificationsCount,
      participantRows,
      recentApplications,
      upcomingInterviewList,
      recentFourWeekApps,
    ] = await Promise.all([
      entitlementService.getEffectiveEntitlements(userId),
      prisma.job.groupBy({
        by: ["status"],
        where: { employerId: employer.id },
        orderBy: { status: "asc" },
        _count: { _all: true },
      }),
      prisma.jobApplication.groupBy({
        by: ["status"],
        where: { job: { employerId: employer.id } },
        orderBy: { status: "asc" },
        _count: { _all: true },
      }),
      prisma.interview.count({
        where: {
          employerId: employer.id,
          scheduledAt: { gte: now },
          status: { in: ["SCHEDULED", "RESCHEDULED"] },
        },
      }),
      prisma.interview.count({
        where: { employerId: employer.id },
      }),
      prisma.notification.count({
        where: { userId, isRead: false },
      }),
      prisma.conversationParticipant.findMany({
        where: { userId },
        select: { conversationId: true, lastReadAt: true },
      }),
      prisma.jobApplication.findMany({
        where: { job: { employerId: employer.id } },
        orderBy: { appliedAt: "desc" },
        take: 6,
        select: {
          id: true,
          status: true,
          appliedAt: true,
          job: { select: { id: true, title: true } },
          jobSeeker: {
            select: {
              designation: true,
              user: { select: { fullName: true } },
            },
          },
        },
      }),
      prisma.interview.findMany({
        where: {
          employerId: employer.id,
          scheduledAt: { gte: now },
          status: { in: ["SCHEDULED", "RESCHEDULED"] },
        },
        orderBy: { scheduledAt: "asc" },
        take: 5,
        select: {
          id: true,
          mode: true,
          scheduledAt: true,
          status: true,
          application: {
            select: { job: { select: { title: true } } },
          },
          jobSeeker: {
            select: { user: { select: { fullName: true } } },
          },
        },
      }),
      prisma.jobApplication.findMany({
        where: {
          job: { employerId: employer.id },
          appliedAt: { gte: twentyEightDaysAgo },
        },
        select: { appliedAt: true },
      }),
    ]);

    const jobStats: Record<string, number> = {
      DRAFT: 0,
      PENDING_APPROVAL: 0,
      REJECTED: 0,
      PUBLISHED: 0,
      PAUSED: 0,
      CLOSED: 0,
      EXPIRED: 0,
      ARCHIVED: 0,
    };
    let totalJobs = 0;
    for (const row of jobCounts) {
      const countVal =
        typeof row._count === "object" && row._count !== null
          ? (row._count._all ?? 0)
          : 0;
      jobStats[row.status] = countVal;
      totalJobs += countVal;
    }

    const appStats: Record<string, number> = {
      SUBMITTED: 0,
      UNDER_REVIEW: 0,
      SHORTLISTED: 0,
      INTERVIEW_SCHEDULED: 0,
      SELECTED: 0,
      REJECTED: 0,
      WITHDRAWN: 0,
    };
    let totalApplications = 0;
    for (const row of appCounts) {
      const countVal =
        typeof row._count === "object" && row._count !== null
          ? (row._count._all ?? 0)
          : 0;
      appStats[row.status] = countVal;
      totalApplications += countVal;
    }

    let unreadMessagesCount = 0;
    if (participantRows.length > 0) {
      const counts = await Promise.all(
        participantRows.map((p) =>
          prisma.message.count({
            where: {
              conversationId: p.conversationId,
              senderUserId: { not: userId },
              ...(p.lastReadAt
                ? { createdAt: { gt: p.lastReadAt } }
                : {}),
            },
          })
        )
      );
      unreadMessagesCount = counts.reduce((sum, c) => sum + c, 0);
    }

    const weeklyApplications = [0, 1, 2, 3].map((idx) => {
      const start = new Date(twentyEightDaysAgo.getTime() + idx * 7 * 86400_000);
      const end =
        idx === 3
          ? now
          : new Date(twentyEightDaysAgo.getTime() + (idx + 1) * 7 * 86400_000);
      const count = recentFourWeekApps.filter((a) =>
        idx === 3
          ? a.appliedAt >= start && a.appliedAt <= end
          : a.appliedAt >= start && a.appliedAt < end
      ).length;
      const fmt = (d: Date) =>
        d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
      return {
        label: idx === 3 ? `Last 7d (${fmt(start)}–${fmt(end)})` : `${fmt(start)}–${fmt(end)}`,
        startDate: start.toISOString(),
        endDate: end.toISOString(),
        count,
      };
    });
    const applicationsLast7Days = recentFourWeekApps.filter(
      (a) => a.appliedAt >= sevenDaysAgo
    ).length;

    return {
      organizationName: employer.organizationName,
      contactName: employer.user.fullName,
      verificationStatus: employer.verificationStatus,
      membership: {
        hasActivePlan: entitlements.hasActivePlan,
        planName: entitlements.planName,
        planCode: entitlements.planCode,
        endsAt: entitlements.endsAt,
        jobPostLimit: entitlements.jobPostLimit,
        jobPostsUsed: entitlements.jobPostsUsed,
        jobPostsReserved: entitlements.jobPostsReserved,
        jobPostsRemaining: entitlements.jobPostsRemaining,
        isUnlimitedJobPosts: entitlements.isUnlimitedJobPosts,
      },
      stats: {
        totalJobs,
        publishedJobs: jobStats.PUBLISHED,
        pendingApprovalJobs: jobStats.PENDING_APPROVAL,
        rejectedJobs: jobStats.REJECTED,
        draftJobs: jobStats.DRAFT,
        pausedJobs: jobStats.PAUSED,
        closedJobs: jobStats.CLOSED,
        totalApplications,
        applicationsLast7Days,
        underReviewApplications: appStats.UNDER_REVIEW,
        shortlistedCandidates: appStats.SHORTLISTED,
        upcomingInterviews,
        totalInterviews,
        selectedCandidates: appStats.SELECTED,
        unreadMessages: unreadMessagesCount,
        unreadNotifications: unreadNotificationsCount,
      },
      weeklyApplications,
      jobStatusDistribution: jobStats,
      applicationStatusDistribution: appStats,
      recentApplications: recentApplications.map((a) => ({
        id: a.id,
        jobId: a.job.id,
        jobTitle: a.job.title,
        candidateName: a.jobSeeker.user.fullName,
        candidateDesignation: a.jobSeeker.designation ?? "",
        status: a.status,
        appliedAt: a.appliedAt.toISOString(),
      })),
      upcomingInterviews: upcomingInterviewList.map((i) => ({
        id: i.id,
        jobTitle: i.application.job.title,
        candidateName: i.jobSeeker.user.fullName,
        mode: i.mode,
        scheduledAt: i.scheduledAt.toISOString(),
        status: i.status,
      })),
    };
  },

  async getEmployerAnalytics(userId: string) {
    const employer = await prisma.employerProfile.findUnique({
      where: { userId },
      select: { id: true },
    });

    if (!employer) {
      throw new AppError("Employer profile not found", 404);
    }

    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const [jobs, applications, interviews] = await Promise.all([
      prisma.job.findMany({
        where: { employerId: employer.id },
        select: {
          id: true,
          title: true,
          status: true,
          specialty: true,
          vacancies: true,
          publishedAt: true,
          _count: { select: { applications: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.jobApplication.findMany({
        where: { job: { employerId: employer.id } },
        select: {
          id: true,
          status: true,
          appliedAt: true,
        },
      }),
      prisma.interview.groupBy({
        by: ["status"],
        where: { employerId: employer.id },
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

    const dailyMap = new Map<string, number>();

    for (const app of applications) {
      statusCounts[app.status] = (statusCounts[app.status] ?? 0) + 1;
      if (app.appliedAt >= thirtyDaysAgo) {
        const dayKey = app.appliedAt.toISOString().slice(0, 10);
        dailyMap.set(dayKey, (dailyMap.get(dayKey) ?? 0) + 1);
      }
    }

    const totalApps = applications.length;
    const shortlistedOrBeyond =
      statusCounts.SHORTLISTED +
      statusCounts.INTERVIEW_SCHEDULED +
      statusCounts.SELECTED;

    const interviewStats: Record<string, number> = {
      SCHEDULED: 0,
      RESCHEDULED: 0,
      COMPLETED: 0,
      CANCELLED: 0,
    };
    for (const row of interviews) {
      const countVal =
        typeof row._count === "object" && row._count !== null
          ? (row._count._all ?? 0)
          : 0;
      interviewStats[row.status] = countVal;
    }

    return {
      summary: {
        totalJobs: jobs.length,
        totalApplications: totalApps,
        shortlistingRate:
          totalApps > 0
            ? Number(((shortlistedOrBeyond / totalApps) * 100).toFixed(1))
            : 0,
        selectionRate:
          totalApps > 0
            ? Number(((statusCounts.SELECTED / totalApps) * 100).toFixed(1))
            : 0,
      },
      statusDistribution: statusCounts,
      funnel: [
        { stage: "Submitted", count: totalApps },
        {
          stage: "Under Review",
          count:
            statusCounts.UNDER_REVIEW +
            shortlistedOrBeyond,
        },
        { stage: "Shortlisted", count: shortlistedOrBeyond },
        {
          stage: "Interviewed",
          count: statusCounts.INTERVIEW_SCHEDULED + statusCounts.SELECTED,
        },
        { stage: "Selected", count: statusCounts.SELECTED },
      ],
      applicationsOverTime: Array.from(dailyMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, count]) => ({ date, count })),
      jobPerformance: jobs.map((j) => ({
        jobId: j.id,
        title: j.title,
        specialty: j.specialty,
        status: j.status,
        vacancies: j.vacancies,
        applicationsCount: j._count.applications,
        publishedAt: j.publishedAt?.toISOString() ?? null,
      })),
      interviewStatistics: interviewStats,
    };
  },
};

