import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Prisma } from "../generated/prisma/client";
import { prisma } from "../config/database";
import { env } from "../config/env";
import { AppError } from "../utils/AppError";
import { createNotification } from "./notification.service";
import {
  entitlementService,
  findEligibleActiveSubscription,
  syncAndLockUserSubscriptions,
} from "./entitlement.service";

const checkoutSchema = z.object({
  planId: z.string().min(1, "Plan ID is required"),
  billingCycle: z.enum(["monthly", "yearly", "plan_default"]).optional(),
  mode: z.enum(["NEW", "RENEW"]).default("NEW"),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
});

function addMonthsSafe(baseDate: Date, months: number): Date {
  const result = new Date(baseDate.getTime());
  const targetMonth = result.getMonth() + months;
  const day = result.getDate();
  result.setMonth(targetMonth);
  // Clamp month-end overflow (e.g., Jan 31 + 1 month -> Feb 28/29)
  if (result.getDate() < day) {
    result.setDate(0);
  }
  return result;
}

function formatDurationCode(durationMonths: number): string {
  return durationMonths === 1 ? "1_MONTH" : `${durationMonths}_MONTHS`;
}

function formatPlanDto(p: {
  id: string;
  code: string;
  name: string;
  audience: string;
  description: string;
  price: Prisma.Decimal;
  durationMonths: number;
  monthlyPrice: Prisma.Decimal;
  yearlyPrice: Prisma.Decimal;
  currency: string;
  applicationLimit: number;
  isUnlimitedApplications: boolean;
  jobPostLimit: number | null;
  isUnlimitedJobPosts: boolean;
  talentSearchAccess: boolean;
  talentSearchLimit: number | null;
  viewApplicantsAccess: boolean;
  chatAccess: boolean;
  newsPostAccess: boolean;
  portfolioAccess: boolean;
  featuredProfileAccess: boolean;
  featuredJobAccess: boolean;
  features: Prisma.JsonValue;
  isActive: boolean;
  isPopular: boolean;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    ...p,
    price: Number(p.price),
    monthlyPrice: Number(p.monthlyPrice),
    yearlyPrice: Number(p.yearlyPrice),
    jobPostLimit: p.jobPostLimit ?? 0,
  };
}

function formatSubscriptionDto(s: {
  id: string;
  userId: string;
  planId: string;
  billingCycle: string;
  pricePaid: Prisma.Decimal;
  currency: string;
  status: string;
  startsAt: Date;
  endsAt: Date;
  cancelledAt: Date | null;
  revokedAt: Date | null;
  isTestSubscription: boolean;
  renewalOfSubscriptionId: string | null;
  planCodeSnapshot: string;
  planNameSnapshot: string;
  durationMonthsSnapshot: number;
  priceSnapshot: Prisma.Decimal;
  applicationLimitSnapshot: number;
  isUnlimitedApplicationsSnapshot: boolean;
  jobPostLimitSnapshot: number;
  isUnlimitedJobPostsSnapshot: boolean;
  talentSearchAccessSnapshot: boolean;
  talentSearchLimitSnapshot: number | null;
  viewApplicantsAccessSnapshot: boolean;
  chatAccessSnapshot: boolean;
  newsPostAccessSnapshot: boolean;
  portfolioAccessSnapshot: boolean;
  featuredProfileAccessSnapshot: boolean;
  featuredJobAccessSnapshot: boolean;
  applicationsUsed: number;
  jobPostsUsed: number;
  jobPostsReserved: number;
  createdAt: Date;
  updatedAt: Date;
  plan: {
    id: string;
    code: string;
    name: string;
    audience: string;
    price: Prisma.Decimal;
    durationMonths: number;
    monthlyPrice: Prisma.Decimal;
    yearlyPrice: Prisma.Decimal;
    currency: string;
  };
}) {
  return {
    ...s,
    pricePaid: Number(s.pricePaid),
    priceSnapshot: Number(s.priceSnapshot),
    plan: {
      ...s.plan,
      price: Number(s.plan.price),
      monthlyPrice: Number(s.plan.monthlyPrice),
      yearlyPrice: Number(s.plan.yearlyPrice),
    },
  };
}

export interface SubscriptionActivationInput {
  userId: string;
  planId: string;
  billingCycle?: "monthly" | "yearly" | "plan_default";
  mode?: "NEW" | "RENEW";
  idempotencyKey?: string;
  provider: string;
  transactionRef?: string;
  isTestPayment: boolean;
  metadata?: Prisma.InputJsonValue;
}

export const billingService = {
  async listActivePlans(audience?: "JOB_SEEKER" | "EMPLOYER") {
    const plans = await prisma.membershipPlan.findMany({
      where: {
        isActive: true,
        ...(audience ? { audience } : {}),
      },
      orderBy: [{ audience: "asc" }, { durationMonths: "asc" }, { price: "asc" }],
    });

    return plans.map(formatPlanDto);
  },

  async getMySubscriptionAndEntitlements(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (!user) throw new AppError("User not found", 404);

    const now = new Date();
    const [eligibleActive, scheduledSub, history, entitlements] =
      await Promise.all([
        findEligibleActiveSubscription(prisma, userId, now),
        prisma.subscription.findFirst({
          where: {
            userId,
            status: "SCHEDULED",
            revokedAt: null,
            endsAt: { gt: now },
          },
          orderBy: { startsAt: "asc" },
          include: {
            plan: {
              select: {
                id: true,
                code: true,
                name: true,
                audience: true,
                price: true,
                durationMonths: true,
                monthlyPrice: true,
                yearlyPrice: true,
                currency: true,
              },
            },
          },
        }),
        prisma.subscription.findMany({
          where: { userId },
          orderBy: { createdAt: "desc" },
          include: {
            plan: {
              select: { name: true, code: true, durationMonths: true },
            },
          },
        }),
        entitlementService.getEffectiveEntitlements(userId),
      ]);

    const currentSubscription = eligibleActive
      ? await prisma.subscription.findUnique({
          where: { id: eligibleActive.id },
          include: {
            plan: {
              select: {
                id: true,
                code: true,
                name: true,
                audience: true,
                price: true,
                durationMonths: true,
                monthlyPrice: true,
                yearlyPrice: true,
                currency: true,
              },
            },
          },
        })
      : null;

    return {
      currentSubscription: currentSubscription
        ? formatSubscriptionDto(currentSubscription)
        : null,
      scheduledRenewal: scheduledSub
        ? formatSubscriptionDto(scheduledSub)
        : null,
      entitlements,
      history: history.map((h) => ({
        ...h,
        pricePaid: Number(h.pricePaid),
        priceSnapshot: Number(h.priceSnapshot),
      })),
    };
  },

  async listMyPayments(userId: string) {
    const payments = await prisma.payment.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: {
        subscription: {
          select: {
            billingCycle: true,
            planNameSnapshot: true,
            durationMonthsSnapshot: true,
            plan: { select: { name: true } },
          },
        },
      },
    });

    return payments.map((p) => ({
      ...p,
      amount: Number(p.amount),
      planName:
        p.subscription?.planNameSnapshot ||
        p.subscription?.plan.name ||
        "Membership",
      billingCycle: p.subscription?.billingCycle ?? "1_MONTH",
      durationMonths: p.subscription?.durationMonthsSnapshot ?? 1,
    }));
  },

  async activateSubscriptionTransaction(input: SubscriptionActivationInput) {
    const mode = input.mode ?? "NEW";

    try {
      return await prisma.$transaction(async (tx) => {
        if (input.idempotencyKey) {
          const existingPayment = await tx.payment.findUnique({
            where: { idempotencyKey: input.idempotencyKey },
            include: {
              subscription: {
                include: {
                  plan: {
                    select: {
                      id: true,
                      code: true,
                      name: true,
                      audience: true,
                      price: true,
                      durationMonths: true,
                      monthlyPrice: true,
                      yearlyPrice: true,
                      currency: true,
                    },
                  },
                },
              },
            },
          });

          if (existingPayment) {
            if (existingPayment.userId !== input.userId) {
              throw new AppError("Conflicting payment idempotency key.", 409);
            }
            if (existingPayment.subscription) {
              return {
                idempotentReplay: true,
                subscription: formatSubscriptionDto(existingPayment.subscription),
                payment: {
                  ...existingPayment,
                  amount: Number(existingPayment.amount),
                },
              };
            }
          }
        }

        const now = new Date();
        await syncAndLockUserSubscriptions(tx, input.userId, now);

        const user = await tx.user.findUnique({
          where: { id: input.userId },
          select: { id: true, role: true, status: true },
        });
        if (!user || user.status !== "ACTIVE") {
          throw new AppError("Active user account not found", 404);
        }

        const plan = await tx.membershipPlan.findFirst({
          where: {
            OR: [{ id: input.planId }, { code: input.planId }],
            isActive: true,
          },
        });

        if (!plan) {
          throw new AppError("Membership plan not found or inactive", 404);
        }

        if (plan.audience !== user.role) {
          throw new AppError(
            "This membership plan is not available for your account role",
            403
          );
        }

        if (
          input.billingCycle &&
          input.billingCycle !== "plan_default"
        ) {
          if (
            (input.billingCycle === "monthly" && plan.durationMonths !== 1) ||
            (input.billingCycle === "yearly" && plan.durationMonths !== 12)
          ) {
            throw new AppError(
              `Selected billing cycle does not match this plan's ${plan.durationMonths}-month duration.`,
              400
            );
          }
        }

        const amount = Number(plan.price);
        if (amount <= 0) {
          throw new AppError(
            "Membership plan price must be configured above 0.",
            400
          );
        }

        const activeSub = await tx.subscription.findFirst({
          where: {
            userId: input.userId,
            status: "ACTIVE",
            revokedAt: null,
            endsAt: { gt: now },
          },
          orderBy: { endsAt: "desc" },
        });

        const existingScheduled = await tx.subscription.findFirst({
          where: {
            userId: input.userId,
            status: "SCHEDULED",
            revokedAt: null,
            endsAt: { gt: now },
          },
        });

        if (existingScheduled) {
          throw new AppError(
            "A renewal is already scheduled for your account.",
            409
          );
        }

        let targetStatus: "ACTIVE" | "SCHEDULED" = "ACTIVE";
        let startsAt = now;
        let renewalOfSubscriptionId: string | null = null;

        if (activeSub) {
          if (mode !== "RENEW") {
            throw new AppError(
              "You already have an active subscription. Renew to queue your next period after expiry.",
              409
            );
          }
          if (activeSub.planId !== plan.id) {
            throw new AppError(
              "Early plan upgrades before your current subscription expires are currently deferred.",
              409
            );
          }
          targetStatus = "SCHEDULED";
          startsAt = activeSub.endsAt;
          renewalOfSubscriptionId = activeSub.id;
        }

        const endsAt = addMonthsSafe(startsAt, plan.durationMonths);
        const billingCycle = formatDurationCode(plan.durationMonths);

        const subscription = await tx.subscription.create({
          data: {
            userId: input.userId,
            planId: plan.id,
            billingCycle,
            pricePaid: amount,
            currency: plan.currency,
            status: targetStatus,
            startsAt,
            endsAt,
            isTestSubscription: input.isTestPayment,
            renewalOfSubscriptionId,
            planCodeSnapshot: plan.code,
            planNameSnapshot: plan.name,
            durationMonthsSnapshot: plan.durationMonths,
            priceSnapshot: amount,
            applicationLimitSnapshot: plan.applicationLimit,
            isUnlimitedApplicationsSnapshot: plan.isUnlimitedApplications,
            jobPostLimitSnapshot: plan.jobPostLimit ?? 0,
            isUnlimitedJobPostsSnapshot: plan.isUnlimitedJobPosts,
            talentSearchAccessSnapshot: plan.talentSearchAccess,
            talentSearchLimitSnapshot: plan.talentSearchLimit,
            viewApplicantsAccessSnapshot: plan.viewApplicantsAccess,
            chatAccessSnapshot: plan.chatAccess,
            newsPostAccessSnapshot: plan.newsPostAccess,
            portfolioAccessSnapshot: plan.portfolioAccess,
            featuredProfileAccessSnapshot: plan.featuredProfileAccess,
            featuredJobAccessSnapshot: plan.featuredJobAccess,
          },
          include: {
            plan: {
              select: {
                id: true,
                code: true,
                name: true,
                audience: true,
                price: true,
                durationMonths: true,
                monthlyPrice: true,
                yearlyPrice: true,
                currency: true,
              },
            },
          },
        });

        const txnRef =
          input.transactionRef ||
          `${input.isTestPayment ? "TEST-TXN" : "TXN"}-${randomUUID().slice(0, 12).toUpperCase()}`;

        const payment = await tx.payment.create({
          data: {
            userId: input.userId,
            subscriptionId: subscription.id,
            provider: input.provider,
            transactionRef: txnRef,
            invoiceNumber: `INV-${new Date().getFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`,
            idempotencyKey: input.idempotencyKey ?? null,
            amount,
            currency: plan.currency,
            status: "CONFIRMED",
            isTestPayment: input.isTestPayment,
            paidAt: now,
            metadata: input.metadata ?? {
              planCode: plan.code,
              durationMonths: plan.durationMonths,
              mode,
            },
          },
        });

        await createNotification(tx, {
          userId: input.userId,
          type: "MEMBERSHIP_UPDATE",
          title:
            targetStatus === "SCHEDULED"
              ? `Renewal Scheduled (${plan.name})`
              : `Membership Activated (${plan.name})`,
          message:
            targetStatus === "SCHEDULED"
              ? `Your ${plan.name} (${plan.durationMonths}-month) renewal is scheduled from ${startsAt.toLocaleDateString("en-IN")} to ${endsAt.toLocaleDateString("en-IN")}.`
              : `Your ${plan.name} (${plan.durationMonths}-month) plan is now active until ${endsAt.toLocaleDateString("en-IN")}.`,
          link:
            user.role === "EMPLOYER"
              ? "/employer/membership"
              : "/job-seeker/membership",
          entityType: "Subscription",
          entityId: subscription.id,
        });

        return {
          idempotentReplay: false,
          subscription: formatSubscriptionDto(subscription),
          payment: {
            ...payment,
            amount: Number(payment.amount),
          },
        };
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new AppError(
          "Duplicate subscription activation request detected.",
          409
        );
      }
      throw error;
    }
  },

  async testCheckout(userId: string, body: unknown) {
    if (env.NODE_ENV === "production") {
      throw new AppError(
        "Test payment checkout is disabled in production. Configure a live payment provider.",
        403
      );
    }

    const { planId, billingCycle, mode, idempotencyKey } =
      checkoutSchema.parse(body);

    return this.activateSubscriptionTransaction({
      userId,
      planId,
      billingCycle,
      mode,
      idempotencyKey,
      provider: "TEST_GATEWAY",
      isTestPayment: true,
      metadata: {
        mode: "DEVELOPMENT_TEST_CHECKOUT",
        requestedMode: mode,
      },
    });
  },
};
