import { prisma } from "../config/database";
import { Prisma } from "../generated/prisma/client";
import { adminService } from "./admin.service";
import { createNotification } from "./notification.service";

export interface SchedulerRunSummary {
  ranAt: string;
  scheduledNewsPublished: number;
  upcomingEventsScanned: number;
  upcomingEventRemindersSent: number;
  expiringMembershipNoticesSent: number;
}

const DEFAULT_INTERVAL_MS = 15 * 60 * 1000;
const INITIAL_DELAY_MS = 15 * 1000;
const EXPIRY_WARNING_DAYS = 3;

let startupTimer: NodeJS.Timeout | null = null;
let recurringTimer: NodeJS.Timeout | null = null;
let activeRunPromise: Promise<SchedulerRunSummary> | null = null;

function isUniqueViolation(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError &&
    err.code === "P2002"
  );
}

/**
 * Claims an idempotency marker in `platform_settings` inside a transaction.
 * Returns `false` if another instance or earlier run already recorded `key`.
 */
async function claimRunMarker(
  tx: Prisma.TransactionClient,
  key: string,
  description: string
): Promise<boolean> {
  try {
    await tx.platformSetting.create({
      data: {
        key,
        value: new Date().toISOString(),
        description,
      },
    });
    return true;
  } catch (err) {
    if (isUniqueViolation(err)) {
      return false;
    }
    throw err;
  }
}

/**
 * Processes due scheduled healthcare news articles whose `scheduledAt` timestamp
 * has passed and sends author/reader notifications exactly once across instances.
 */
async function publishDueScheduledNews(): Promise<number> {
  const now = new Date();
  const dueArticles = await prisma.newsArticle.findMany({
    where: {
      status: "PUBLISHED",
      scheduledAt: { not: null, lte: now },
    },
    select: {
      id: true,
      title: true,
      slug: true,
      category: true,
      authorUserId: true,
    },
    take: 50,
  });

  let processedCount = 0;

  for (const article of dueArticles) {
    const markerKey = `sched:news:${article.id}`;
    const existingMarker = await prisma.platformSetting.findUnique({
      where: { key: markerKey },
      select: { id: true },
    });
    if (existingMarker) continue;

    // Avoid duplicate notifications if Admin approved with an immediate/past timestamp.
    const priorImmediateNotification = await prisma.notification.findFirst({
      where: {
        entityType: "NewsArticle",
        entityId: article.id,
        title: {
          in: ["News Article Published", "New Healthcare News Published"],
        },
      },
      select: { id: true },
    });

    const notified = await prisma.$transaction(async (tx) => {
      const claimed = await claimRunMarker(
        tx,
        markerKey,
        "Scheduled healthcare news publication notification marker"
      );
      if (!claimed || priorImmediateNotification) {
        return false;
      }

      if (article.authorUserId) {
        await createNotification(tx, {
          userId: article.authorUserId,
          type: "SYSTEM",
          title: "News Article Published",
          message: `Your scheduled article "${article.title}" is now published.`,
          link: `/news/${article.slug}`,
          entityType: "NewsArticle",
          entityId: article.id,
        });
      }

      const eligibleReaders = await tx.user.findMany({
        where: {
          status: "ACTIVE",
          ...(article.authorUserId ? { id: { not: article.authorUserId } } : {}),
          subscriptions: {
            some: {
              status: "ACTIVE",
              revokedAt: null,
              startsAt: { lte: now },
              endsAt: { gt: now },
              newsPostAccessSnapshot: true,
            },
          },
        },
        select: { id: true },
        take: 50,
      });

      for (const reader of eligibleReaders) {
        await createNotification(tx, {
          userId: reader.id,
          type: "SYSTEM",
          title: "New Healthcare News Published",
          message: `${article.title} (${article.category})`,
          link: `/news/${article.slug}`,
          entityType: "NewsArticle",
          entityId: article.id,
        });
      }

      return true;
    });

    if (notified) {
      processedCount++;
    }
  }

  return processedCount;
}

/**
 * Sends idempotent in-app membership expiry warnings for active, non-test
 * subscriptions expiring within the next 3 days.
 */
async function notifyExpiringSubscriptions(): Promise<number> {
  const now = new Date();
  const warningHorizon = new Date(
    now.getTime() + EXPIRY_WARNING_DAYS * 24 * 60 * 60 * 1000
  );

  const expiringSubscriptions = await prisma.subscription.findMany({
    where: {
      status: "ACTIVE",
      revokedAt: null,
      isTestSubscription: false,
      startsAt: { lte: now },
      endsAt: { gt: now, lte: warningHorizon },
      user: { status: "ACTIVE" },
    },
    select: {
      id: true,
      userId: true,
      endsAt: true,
      planNameSnapshot: true,
      user: { select: { role: true } },
    },
    take: 100,
  });

  let sentCount = 0;

  for (const sub of expiringSubscriptions) {
    const expiryDateKey = sub.endsAt.toISOString().slice(0, 10);
    const markerKey = `sched:sub_exp:${sub.id}:${expiryDateKey}`;
    const existingMarker = await prisma.platformSetting.findUnique({
      where: { key: markerKey },
      select: { id: true },
    });
    if (existingMarker) continue;

    const membershipLink =
      sub.user.role === "EMPLOYER"
        ? "/employer/membership"
        : "/job-seeker/membership";

    const sent = await prisma.$transaction(async (tx) => {
      const claimed = await claimRunMarker(
        tx,
        markerKey,
        "Membership expiry warning notification marker"
      );
      if (!claimed) return false;

      const planLabel = sub.planNameSnapshot || "Membership";
      await createNotification(tx, {
        userId: sub.userId,
        type: "MEMBERSHIP_UPDATE",
        title: "Membership Expiring Soon",
        message: `Your ${planLabel} plan expires on ${sub.endsAt.toLocaleDateString("en-IN")}. Renew early to avoid interruption.`,
        link: membershipLink,
        entityType: "Subscription",
        entityId: sub.id,
      });

      return true;
    });

    if (sent) {
      sentCount++;
    }
  }

  return sentCount;
}

/**
 * Executes all periodic background tasks once, deduplicating overlapping local invocations
 * and preserving cross-instance idempotency via database unique markers.
 */
async function executeScheduledTasks(): Promise<SchedulerRunSummary> {
  const scheduledNewsPublished = await publishDueScheduledNews();
  const eventResult = await adminService.sendUpcomingEventReminders();
  const expiringMembershipNoticesSent = await notifyExpiringSubscriptions();

  return {
    ranAt: new Date().toISOString(),
    scheduledNewsPublished,
    upcomingEventsScanned: eventResult.eventsScanned,
    upcomingEventRemindersSent: eventResult.remindersSent,
    expiringMembershipNoticesSent,
  };
}

export const schedulerService = {
  async runScheduledTasks(): Promise<SchedulerRunSummary> {
    if (activeRunPromise) {
      return activeRunPromise;
    }

    activeRunPromise = executeScheduledTasks().finally(() => {
      activeRunPromise = null;
    });

    return activeRunPromise;
  },

  startInProcessScheduler(intervalMs = DEFAULT_INTERVAL_MS): void {
    if (startupTimer || recurringTimer) {
      return;
    }

    const safeTrigger = () => {
      void schedulerService.runScheduledTasks().catch((err) => {
        console.error("[scheduler] Background run failed:", err);
      });
    };

    startupTimer = setTimeout(() => {
      startupTimer = null;
      safeTrigger();
    }, INITIAL_DELAY_MS);
    startupTimer.unref();

    recurringTimer = setInterval(safeTrigger, intervalMs);
    recurringTimer.unref();
  },

  stopInProcessScheduler(): void {
    if (startupTimer) {
      clearTimeout(startupTimer);
      startupTimer = null;
    }
    if (recurringTimer) {
      clearInterval(recurringTimer);
      recurringTimer = null;
    }
  },
};

