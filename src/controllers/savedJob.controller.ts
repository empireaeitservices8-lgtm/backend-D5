import type { Request, Response, NextFunction } from "express";
import { savedJobService } from "../services/savedJob.service";
import { sendSuccess } from "../utils/apiResponse";
import { getAuthUser, getParamId } from "../utils/requestHelpers";

export const listSavedJobs = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const result = await savedJobService.listSavedJobs(user.id, req.query);
    sendSuccess(res, "Saved jobs retrieved successfully", result);
  } catch (error) {
    next(error);
  }
};

export const getSavedJobIds = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const ids = await savedJobService.getSavedJobIds(user.id);
    sendSuccess(res, "Saved job IDs retrieved", { savedIds: ids });
  } catch (error) {
    next(error);
  }
};

export const saveJob = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const jobId = getParamId(req, "jobId", "Job ID");
    const result = await savedJobService.saveJob(user.id, jobId);
    sendSuccess(res, "Job saved successfully", result, 201);
  } catch (error) {
    next(error);
  }
};

export const removeSavedJob = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const jobId = getParamId(req, "jobId", "Job ID");
    await savedJobService.removeSavedJob(user.id, jobId);
    sendSuccess(res, "Job removed from saved list", null);
  } catch (error) {
    next(error);
  }
};

