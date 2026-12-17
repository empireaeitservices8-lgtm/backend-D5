import type { Request, Response, NextFunction } from "express";
import { dashboardOverviewService } from "../services/dashboardOverview.service";
import { sendSuccess } from "../utils/apiResponse";
import { getAuthUser } from "../utils/requestHelpers";

export const getJobSeekerOverview = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await dashboardOverviewService.getJobSeekerOverview(user.id);
    sendSuccess(res, "Job seeker overview retrieved successfully", data);
  } catch (error) {
    next(error);
  }
};

export const getEmployerOverview = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await dashboardOverviewService.getEmployerOverview(user.id);
    sendSuccess(res, "Employer overview retrieved successfully", data);
  } catch (error) {
    next(error);
  }
};

export const getEmployerAnalytics = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await dashboardOverviewService.getEmployerAnalytics(user.id);
    sendSuccess(res, "Employer analytics retrieved successfully", data);
  } catch (error) {
    next(error);
  }
};

