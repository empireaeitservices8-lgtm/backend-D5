import { Prisma, type UserRole } from "../generated/prisma/client";
import { prisma } from "../config/database";
import { env } from "../config/env";
import { AppError } from "../utils/AppError";

export type DbClient = Prisma.TransactionClient | typeof prisma;

export type BooleanCapability =
  | "viewApplicantsAccess"
  | "talentSearchAccess"
  | "chatAccess"
  | "newsPostAccess"
  | "portfolioAccess"
  | "featuredProfileAccess"
  | "featuredJobAccess";

export interface PlanEntitlements {
  hasActivePlan: boolean;
  isActive: boolean;
  subscriptionId: string | null;
  planName: string | null;
  planCode: string | null;
  pricePaid: number | null;
  currency: string;
  durationMonths: number | null;
  startsAt: string | null;
  endsAt: string | null;
  isTestSubscription: boolean;

  applicationLimit: number;
  isUnlimitedApplications: boolean;
  applicationsUsed: number;
  applicationsRemaining: number | null;

  jobPostLimit: number;
  isUnlimitedJobPosts: boolean;
  jobPostsUsed: number;
  jobPostsReserved: number;
  jobPostsRemaining: number | null;

  viewApplicantsAccess: boolean;
  talentSearchAccess: boolean;
  chatAccess: boolean;
  newsPostAccess: boolean;
  portfolioAccess: boolean;
  featuredProfileAccess: boolean;
  featuredJobAccess: boolean;
}

const CAPABILITY_LABELS: Record<BooleanCapability, string> = {
  viewApplicantsAccess: "view job applicants",
  talentSearchAccess: "search healthcare talent",
  chatAccess: "send messages",
  newsPostAccess: "publish healthcare news",
  portfolioAccess: "publish a public professional portfolio",
  featuredProfileAccess: "feature your professional profile",
  featuredJobAccess: "publish featured job listings",
};

function isTestPaymentAllowedInEnv(): boolean {
  return env.NODE_ENV !== "production";
}

function emptyEntitlements(): PlanEntitlements {
  return {
    hasActivePlan: false,
    isActive: false,
    subscriptionId: null,
    planName: null,
    planCode: null,
    pricePaid: null,
    currency: "INR",
    durationMonths: null,
    startsAt: null,
    endsAt: null,
    isTestSubscription: false,

    applicationLimit: 0,
    isUnlimitedApplications: false,
    applicationsUsed: 0,
    applicationsRemaining: 0,

    jobPostLimit: 0,
    isUnlimitedJobPosts: false,
    jobPostsUsed: 0,
    jobPostsReserved: 0,
    jobPostsRemaining: 0,

    viewApplicantsAccess: false,
    talentSearchAccess: false,
    chatAccess: false,
    newsPostAccess: false,
    portfolioAccess: false,
    featuredProfileAccess: false,
    featuredJobAccess: false,
  };
}

export function formatSubscriptionEntitlements(sub: {
  id: string;
  planNameSnapshot: string;
  planCodeSnapshot: string;
  pricePaid: Prisma.Decimal | number;
  currency: string;
  durationMonthsSnapshot: number;
  startsAt: Date;
  endsAt: Date;
  isTestSubscription: boolean;
  applicationLimitSnapshot: number;
  isUnlimitedApplicationsSnapshot: boolean;
  applicationsUsed: number;
  jobPostLimitSnapshot: number;
  isUnlimitedJobPostsSnapshot: boolean;
  jobPostsUsed: number;
  jobPostsReserved: number;
  viewApplicantsAccessSnapshot: boolean;
  talentSearchAccessSnapshot: boolean;
  chatAccessSnapshot: boolean;
  newsPostAccessSnapshot: boolean;
  portfolioAccessSnapshot: boolean;
  featuredProfileAccessSnapshot: boolean;
  featuredJobAccessSnapshot: boolean;
}): PlanEntitlements {
  const applicationsRemaining = sub.isUnlimitedApplicationsSnapshot
    ? null
    : Math.max(0, sub.applicationLimitSnapshot - sub.applicationsUsed);

  const jobPostsRemaining = sub.isUnlimitedJobPostsSnapshot
    ? null
    : Math.max(
        0,
        sub.jobPostLimitSnapshot - sub.jobPostsUsed - sub.jobPostsReserved
      );

  return {
    hasActivePlan: true,
    isActive: true,
    subscriptionId: sub.id,
    planName: sub.planNameSnapshot || null,
    planCode: sub.planCodeSnapshot || null,
    pricePaid: Number(sub.pricePaid),
    currency: sub.currency,
    durationMonths: sub.durationMonthsSnapshot,
    startsAt: sub.startsAt.toISOString(),
    endsAt: sub.endsAt.toISOString(),
    isTestSubscription: sub.isTestSubscription,

    applicationLimit: sub.applicationLimitSnapshot,
    isUnlimitedApplications: sub.isUnlimitedApplicationsSnapshot,
    applicationsUsed: sub.applicationsUsed,
    applicationsRemaining,

    jobPostLimit: sub.jobPostLimitSnapshot,
    isUnlimitedJobPosts: sub.isUnlimitedJobPostsSnapshot,
    jobPostsUsed: sub.jobPostsUsed,
    jobPostsReserved: sub.jobPostsReserved,
    jobPostsRemaining,

    viewApplicantsAccess: sub.viewApplicantsAccessSnapshot,
    talentSearchAccess: sub.talentSearchAccessSnapshot,
    chatAccess: sub.chatAccessSnapshot,
    newsPostAccess: sub.newsPostAccessSnapshot,
    portfolioAccess: sub.portfolioAccessSnapshot,
    featuredProfileAccess: sub.featuredProfileAccessSnapshot,
    featuredJobAccess: sub.featuredJobAccessSnapshot,
  };
}

/**
 * Synchronizes expired/due scheduled subscriptions for a user inside an open write transaction
 * after acquiring an exclusive row lock on the owning user record.
 */
export async function syncAndLockUserSubscriptions(
  tx: Prisma.TransactionClient,
  userId: string,
  now = new Date()
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;

  await tx.subscription.updateMany({
    where: {
      userId,
      status: { in: ["ACTIVE", "SCHEDULED"] },
      endsAt: { lte: now },
    },
    data: { status: "EXPIRED" },
  });

  const activeCount = await tx.subscription.count({
    where: {
      userId,
      status: "ACTIVE",
      revokedAt: null,
      startsAt: { lte: now },
      endsAt: { gt: now },
    },
  });

  if (activeCount === 0) {
    const dueScheduled = await tx.subscription.findFirst({
      where: {
        userId,
        status: "SCHEDULED",
        revokedAt: null,
        startsAt: { lte: now },
        endsAt: { gt: now },
      },
      orderBy: { startsAt: "asc" },
    });

    if (dueScheduled) {
      await tx.subscription.update({
        where: { id: dueScheduled.id },
        data: { status: "ACTIVE" },
      });
    }
  }
}

function isSubscriptionEligibleInCurrentEnv(sub: {
  isTestSubscription: boolean;
  payments?: Array<{
    status: string;
    isTestPayment: boolean;
    provider: string;
  }>;
}): boolean {
  const hasConfirmedPayment =
    !sub.payments ||
    sub.payments.some((p) => p.status === "CONFIRMED");

  if (!hasConfirmedPayment) {
    return false;
  }

  if (isTestPaymentAllowedInEnv()) {
    return true;
  }

  if (sub.isTestSubscription) {
    return false;
  }

  if (!sub.payments || sub.payments.length === 0) {
    return false;
  }

  return sub.payments.some(
    (p) =>
      p.status === "CONFIRMED" &&
      !p.isTestPayment &&
      p.provider !== "TEST_GATEWAY"
  );
}

export async function findEligibleActiveSubscription(
  db: DbClient,
  userId: string,
  now = new Date()
) {
  const candidates = await db.subscription.findMany({
    where: {
      userId,
      status: { in: ["ACTIVE", "SCHEDULED"] },
      revokedAt: null,
      startsAt: { lte: now },
      endsAt: { gt: now },
    },
    orderBy: [{ status: "asc" }, { startsAt: "asc" }],
    include: {
      payments: {
        select: {
          status: true,
          isTestPayment: true,
          provider: true,
        },
      },
    },
  });

  const active = candidates.find(
    (s) => s.status === "ACTIVE" && isSubscriptionEligibleInCurrentEnv(s)
  );
  if (active) return active;

  // If no ACTIVE row exists yet, a due SCHEDULED renewal whose window started becomes effective
  const anyActiveExists = candidates.some((s) => s.status === "ACTIVE");
  if (!anyActiveExists) {
    return (
      candidates.find(
        (s) =>
          s.status === "SCHEDULED" && isSubscriptionEligibleInCurrentEnv(s)
      ) ?? null
    );
  }

  return null;
}

export const entitlementService = {
  async getEffectiveEntitlements(
    userId: string,
    db: DbClient = prisma
  ): Promise<PlanEntitlements> {
    const now = new Date();
    const sub = await findEligibleActiveSubscription(db, userId, now);
    if (!sub) {
      return emptyEntitlements();
    }
    return formatSubscriptionEntitlements(sub);
  },

  async assertCapability(
    db: DbClient,
    userId: string,
    capability: BooleanCapability,
    expectedRole?: UserRole
  ): Promise<PlanEntitlements> {
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, status: true },
    });

    if (!user || user.status !== "ACTIVE") {
      throw new AppError("Account is not active.", 403);
    }

    if (expectedRole && user.role !== expectedRole) {
      throw new AppError(
        "Your account role does not permit this operation.",
        403
      );
    }

    const entitlements = await this.getEffectiveEntitlements(userId, db);
    if (!entitlements.hasActivePlan) {
      throw new AppError(
        `An active paid subscription is required to ${CAPABILITY_LABELS[capability]}.`,
        403
      );
    }

    if (!entitlements[capability]) {
      throw new AppError(
        `Your current membership plan (${entitlements.planName ?? "Plan"}) does not include permission to ${CAPABILITY_LABELS[capability]}.`,
        403
      );
    }

    return entitlements;
  },

  /**
   * Atomically verifies an active JOB_SEEKER subscription and consumes 1 application slot
   * inside the enclosing database transaction. Any outer error automatically rolls back usage.
   */
  async consumeApplicationQuota(
    tx: Prisma.TransactionClient,
    userId: string
  ) {
    const now = new Date();
    await syncAndLockUserSubscriptions(tx, userId, now);

    const sub = await findEligibleActiveSubscription(tx, userId, now);
    if (!sub) {
      throw new AppError(
        "An active Job Seeker subscription is required to apply for jobs.",
        403
      );
    }

    if (sub.isUnlimitedApplicationsSnapshot) {
      return sub;
    }

    const affected = await tx.$executeRaw`
      UPDATE subscriptions
      SET applications_used = applications_used + 1,
          updated_at = NOW(3)
      WHERE id = ${sub.id}
        AND user_id = ${userId}
        AND status = 'ACTIVE'
        AND revoked_at IS NULL
        AND starts_at <= ${now}
        AND ends_at > ${now}
        AND is_unlimited_applications_snapshot = false
        AND applications_used < application_limit_snapshot
    `;

    if (Number(affected) !== 1) {
      throw new AppError(
        "Your subscription application allowance has been exhausted. Please renew or upgrade when eligible.",
        403
      );
    }

    return sub;
  },

  /**
   * Reserves 1 job posting allowance when an Employer submits a job for approval.
   * Supports initial submission and safe resubmission after Admin rejection while
   * preventing duplicate reservations for the same job.
   */
  async reserveJobQuota(
    tx: Prisma.TransactionClient,
    employerUserId: string,
    jobId: string
  ) {
    const now = new Date();
    await syncAndLockUserSubscriptions(tx, employerUserId, now);

    const sub = await findEligibleActiveSubscription(tx, employerUserId, now);
    if (!sub) {
      throw new AppError(
        "An active Employer subscription is required to submit or publish jobs.",
        403
      );
    }

    await tx.$queryRaw`SELECT id FROM jobs WHERE id = ${jobId} FOR UPDATE`;

    const existingActive = await tx.jobQuotaReservation.findUnique({
      where: { activeLockKey: jobId },
    });

    if (existingActive) {
      throw new AppError(
        `A ${existingActive.status.toLowerCase()} quota reservation already exists for this job.`,
        409
      );
    }

    const maxAgg = await tx.jobQuotaReservation.aggregate({
      where: { jobId },
      _max: { attemptNumber: true },
    });
    const nextAttempt = (maxAgg._max.attemptNumber ?? 0) + 1;

    if (!sub.isUnlimitedJobPostsSnapshot) {
      const affected = await tx.$executeRaw`
        UPDATE subscriptions
        SET job_posts_reserved = job_posts_reserved + 1,
            updated_at = NOW(3)
        WHERE id = ${sub.id}
          AND user_id = ${employerUserId}
          AND status = 'ACTIVE'
          AND revoked_at IS NULL
          AND starts_at <= ${now}
          AND ends_at > ${now}
          AND is_unlimited_job_posts_snapshot = false
          AND (job_posts_used + job_posts_reserved) < job_post_limit_snapshot
      `;

      if (Number(affected) !== 1) {
        throw new AppError(
          "Your subscription job posting allowance has been reached.",
          403
        );
      }
    }

    const reservation = await tx.jobQuotaReservation.create({
      data: {
        jobId,
        subscriptionId: sub.id,
        attemptNumber: nextAttempt,
        status: "RESERVED",
        activeLockKey: jobId,
        reservedAt: now,
      },
    });

    return { subscription: sub, reservation };
  },

  /**
   * Finalizes a pending job quota reservation upon Admin approval.
   * Idempotent for repeated approvals; aborts if reservation or counters are inconsistent.
   */
  async finalizeJobReservation(
    tx: Prisma.TransactionClient,
    jobId: string,
    options: { allowExpiredReservationApproval?: boolean } = {
      allowExpiredReservationApproval: true,
    }
  ) {
    const existing = await tx.jobQuotaReservation.findUnique({
      where: { activeLockKey: jobId },
      include: {
        subscription: {
          include: {
            payments: {
              select: { status: true, isTestPayment: true, provider: true },
            },
          },
        },
      },
    });

    if (!existing) {
      throw new AppError(
        "No pending job quota reservation exists for this job.",
        409
      );
    }

    if (existing.status === "FINALIZED") {
      return { alreadyFinalized: true, reservation: existing };
    }

    if (existing.status !== "RESERVED") {
      throw new AppError(
        "Reservation is not in a pending state for approval.",
        409
      );
    }

    const sub = existing.subscription;
    if (
      sub.revokedAt ||
      sub.status === "REVOKED" ||
      sub.status === "CANCELLED" ||
      !isSubscriptionEligibleInCurrentEnv(sub)
    ) {
      throw new AppError(
        "The subscription backing this job reservation is no longer valid.",
        403
      );
    }

    if (
      !options.allowExpiredReservationApproval &&
      sub.endsAt.getTime() <= Date.now()
    ) {
      throw new AppError(
        "Cannot approve job because the employer subscription has expired.",
        403
      );
    }

    const now = new Date();
    const updatedResCount = await tx.$executeRaw`
      UPDATE job_quota_reservations
      SET status = 'FINALIZED',
          finalized_at = ${now},
          updated_at = ${now}
      WHERE id = ${existing.id}
        AND status = 'RESERVED'
    `;

    if (Number(updatedResCount) !== 1) {
      throw new AppError(
        "Failed to finalize job quota reservation consistently.",
        409
      );
    }

    if (!sub.isUnlimitedJobPostsSnapshot) {
      const updatedSubCount = await tx.$executeRaw`
        UPDATE subscriptions
        SET job_posts_used = job_posts_used + 1,
            job_posts_reserved = job_posts_reserved - 1,
            updated_at = ${now}
        WHERE id = ${sub.id}
          AND job_posts_reserved >= 1
      `;

      if (Number(updatedSubCount) !== 1) {
        throw new AppError(
          "Inconsistent subscription reserved job counter; transaction aborted.",
          409
        );
      }
    }

    const finalized = await tx.jobQuotaReservation.findUniqueOrThrow({
      where: { id: existing.id },
    });

    return { alreadyFinalized: false, reservation: finalized };
  },

  /**
   * Releases a pending job quota reservation upon Admin rejection so the employer
   * retains their unused allowance and can later resubmit the corrected job.
   */
  async releaseJobReservation(tx: Prisma.TransactionClient, jobId: string) {
    const existing = await tx.jobQuotaReservation.findFirst({
      where: { jobId },
      orderBy: { attemptNumber: "desc" },
      include: { subscription: true },
    });

    if (!existing || existing.status === "RELEASED") {
      return { alreadyReleased: true, reservation: existing };
    }

    if (existing.status === "FINALIZED") {
      throw new AppError(
        "Cannot release quota reservation for an already finalized job.",
        409
      );
    }

    const now = new Date();
    const updatedResCount = await tx.$executeRaw`
      UPDATE job_quota_reservations
      SET status = 'RELEASED',
          released_at = ${now},
          active_lock_key = NULL,
          updated_at = ${now}
      WHERE id = ${existing.id}
        AND status = 'RESERVED'
    `;

    if (Number(updatedResCount) !== 1) {
      throw new AppError(
        "Failed to release job quota reservation consistently.",
        409
      );
    }

    if (!existing.subscription.isUnlimitedJobPostsSnapshot) {
      const updatedSubCount = await tx.$executeRaw`
        UPDATE subscriptions
        SET job_posts_reserved = job_posts_reserved - 1,
            updated_at = ${now}
        WHERE id = ${existing.subscriptionId}
          AND job_posts_reserved >= 1
      `;

      if (Number(updatedSubCount) !== 1) {
        throw new AppError(
          "Inconsistent subscription reserved job counter; transaction aborted.",
          409
        );
      }
    }

    const released = await tx.jobQuotaReservation.findUniqueOrThrow({
      where: { id: existing.id },
    });

    return { alreadyReleased: false, reservation: released };
  },

  /**
   * Releases an active RESERVED quota slot when a first-publication pending job is
   * withdrawn, archived, or expired before approval. Leaves FINALIZED reservations untouched.
   */
  async releasePendingReservationIfExists(
    tx: Prisma.TransactionClient,
    jobId: string
  ) {
    const activeLock = await tx.jobQuotaReservation.findUnique({
      where: { activeLockKey: jobId },
      select: { id: true, status: true },
    });
    if (!activeLock || activeLock.status !== "RESERVED") {
      return { released: false };
    }
    await this.releaseJobReservation(tx, jobId);
    return { released: true };
  },
};

