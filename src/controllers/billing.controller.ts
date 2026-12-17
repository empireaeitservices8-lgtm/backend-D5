import type { Request, Response, NextFunction } from "express";
import { billingService } from "../services/billing.service";
import { sendSuccess } from "../utils/apiResponse";
import { getAuthUser } from "../utils/requestHelpers";

export const listBillingPlans = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const audience =
      user.role === "JOB_SEEKER" || user.role === "EMPLOYER"
        ? user.role
        : undefined;
    const plans = await billingService.listActivePlans(audience);
    sendSuccess(res, "Membership plans retrieved", plans);
  } catch (error) {
    next(error);
  }
};

export const getMySubscription = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await billingService.getMySubscriptionAndEntitlements(
      user.id
    );
    sendSuccess(res, "Subscription details retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const listMyPayments = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const payments = await billingService.listMyPayments(user.id);
    sendSuccess(res, "Payment history retrieved", payments);
  } catch (error) {
    next(error);
  }
};

export const testCheckout = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const result = await billingService.testCheckout(user.id, req.body);
    sendSuccess(
      res,
      "Test membership payment confirmed and subscription activated",
      result,
      201
    );
  } catch (error) {
    next(error);
  }
};

