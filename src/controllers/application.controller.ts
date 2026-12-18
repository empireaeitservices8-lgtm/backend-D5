import type { Request, Response, NextFunction } from "express";
import { applicationService } from "../services/application.service";
import { sendSuccess } from "../utils/apiResponse";
import { getAuthUser, getParamId } from "../utils/requestHelpers";
import { streamPrivateFile } from "../utils/storage";

export const applyForJob = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const application = await applicationService.applyForJob(
      user.id,
      req.body
    );
    sendSuccess(
      res,
      "Application submitted successfully",
      application,
      201
    );
  } catch (error) {
    next(error);
  }
};

export const listApplications = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const result = await applicationService.listApplications(
      user.id,
      req.query
    );
    sendSuccess(res, "Applications retrieved successfully", result);
  } catch (error) {
    next(error);
  }
};

export const getAppliedJobIds = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const appliedJobIds = await applicationService.getAppliedJobIds(
      user.id
    );
    sendSuccess(res, "Applied job IDs retrieved", { appliedJobIds });
  } catch (error) {
    next(error);
  }
};

export const getApplicationById = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Application ID");
    const application = await applicationService.getApplicationById(
      user.id,
      id
    );
    sendSuccess(res, "Application retrieved successfully", application);
  } catch (error) {
    next(error);
  }
};

export const withdrawApplication = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Application ID");
    const application = await applicationService.withdrawApplication(
      user.id,
      id
    );
    sendSuccess(res, "Application withdrawn successfully", application);
  } catch (error) {
    next(error);
  }
};

export const downloadApplicationResume = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Application ID");
    const resume =
      await applicationService.getApplicationResumeSnapshot(user.id, id);
    await streamPrivateFile(res, {
      ...resume,
      inline: req.query.preview === "true",
      missingMessage:
        "Resume file is not available on the server. Please upload a fresh copy in My Resume.",
    });
  } catch (error) {
    next(error);
  }
};

