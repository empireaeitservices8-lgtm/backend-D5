import { z } from "zod";
import { randomUUID } from "node:crypto";
import { prisma } from "../config/database";
import { env } from "../config/env";
import { AppError } from "../utils/AppError";
import { createNotification } from "./notification.service";

const checkoutSchema = z.object({
  planId: z.string().min(1, "Plan ID is required"),
  billingCycle: z.enum(["monthly", "yearly"]),
});

export interface PlanEntitlements {
  planName: string;
  planCode: string;
  jobPostLimit: number | null;
  talentSearchLimit: number | null;
  featuredJobAccess: boolean;
  isActive: boolean;
}

export const billingService = {
  async listActivePlans(audience?: "JOB_SEEKER" | "EMPLOYER") {
    const plans = await prisma.membershipPlan.findMany({
      where: {
        isActive: true,
        ...(audience ? { audience } : {}),
      },
      orderBy: [{ audience: "asc" }, { monthlyPrice: "asc" }],
    });

    return plans.map((p) => ({
      ...p,
      monthlyPrice: Number(p.monthlyPrice),
      yearlyPrice: Number(p.yearlyPrice),
    }));
  },

  async getMySubscriptionAndEntitlements(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (!user) throw new AppError("User not found", 404);

    const activeSub = await prisma.subscription.findFirst({
      where: {
        userId,
        status: "ACTIVE",
        endsAt: { gt: new Date() },
      },
      orderBy: { createdAt: "desc" },
      include: { plan: true },
    });

    const history = await prisma.subscription.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: { plan: { select: { name: true, code: true } } },
    });

    const entitlements: PlanEntitlements = activeSub
      ? {
          planName: activeSub.plan.name,
          planCode: activeSub.plan.code,
          jobPostLimit: activeSub.plan.jobPostLimit,
          talentSearchLimit: activeSub.plan.talentSearchLimit,
          featuredJobAccess: activeSub.plan.featuredJobAccess,
          isActive: true,
        }
      : {
          planName: "Free Starter",
          planCode: "FREE",
          jobPostLimit: user.role === "EMPLOYER" ? 3 : null,
          talentSearchLimit: user.role === "EMPLOYER" ? 10 : null,
          featuredJobAccess: false,
          isActive: true,
        };

    return {
      currentSubscription: activeSub
        ? {
            ...activeSub,
            pricePaid: Number(activeSub.pricePaid),
            plan: {
              ...activeSub.plan,
              monthlyPrice: Number(activeSub.plan.monthlyPrice),
              yearlyPrice: Number(activeSub.plan.yearlyPrice),
            },
          }
        : null,
      entitlements,
      history: history.map((h) => ({
        ...h,
        pricePaid: Number(h.pricePaid),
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
            plan: { select: { name: true } },
          },
        },
      },
    });

    return payments.map((p) => ({
      ...p,
      amount: Number(p.amount),
      planName: p.subscription?.plan.name ?? "Membership",
      billingCycle: p.subscription?.billingCycle ?? "monthly",
    }));
  },

  async testCheckout(userId: string, body: unknown) {
    if (env.NODE_ENV === "production") {
      throw new AppError(
        "Test payment checkout is disabled in production. Configure a live payment provider.",
        403
      );
    }

    const { planId, billingCycle } = checkoutSchema.parse(body);

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true },
    });
    if (!user) throw new AppError("User not found", 404);

    const plan = await prisma.membershipPlan.findFirst({
      where: {
        OR: [{ id: planId }, { code: planId }],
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

    const amount =
      billingCycle === "yearly"
        ? Number(plan.yearlyPrice)
        : Number(plan.monthlyPrice);

    const startsAt = new Date();
    const endsAt = new Date(startsAt);
    endsAt.setDate(
      endsAt.getDate() + (billingCycle === "yearly" ? 365 : 30)
    );

    return prisma.$transaction(async (tx) => {
      await tx.subscription.updateMany({
        where: { userId, status: "ACTIVE" },
        data: { status: "CANCELLED", cancelledAt: startsAt },
      });

      const subscription = await tx.subscription.create({
        data: {
          userId,
          planId: plan.id,
          billingCycle,
          pricePaid: amount,
          currency: plan.currency,
          status: "ACTIVE",
          startsAt,
          endsAt,
        },
        include: { plan: true },
      });

      const payment = await tx.payment.create({
        data: {
          userId,
          subscriptionId: subscription.id,
          provider: "TEST_GATEWAY",
          transactionRef: `TEST-TXN-${randomUUID().slice(0, 12).toUpperCase()}`,
          invoiceNumber: `INV-${new Date().getFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`,
          amount,
          currency: plan.currency,
          status: "CONFIRMED",
          isTestPayment: true,
          paidAt: startsAt,
          metadata: {
            mode: "DEVELOPMENT_TEST_CHECKOUT",
            planCode: plan.code,
            billingCycle,
          },
        },
      });

      await createNotification(tx, {
        userId,
        type: "MEMBERSHIP_UPDATE",
        title: "Membership Activated (Test Payment)",
        message: `Your ${plan.name} (${billingCycle}) plan is now active until ${endsAt.toLocaleDateString("en-IN")}.`,
        link:
          user.role === "EMPLOYER"
            ? "/employer/membership"
            : "/job-seeker/membership",
        entityType: "Subscription",
        entityId: subscription.id,
      });

      return {
        subscription: {
          ...subscription,
          pricePaid: Number(subscription.pricePaid),
        },
        payment: {
          ...payment,
          amount: Number(payment.amount),
        },
      };
    });
  },
};

