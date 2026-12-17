import type { Request, Response, NextFunction } from "express";
import { interviewService } from "../services/interview.service";
import { sendSuccess } from "../utils/apiResponse";
import { getAuthUser, getParamId } from "../utils/requestHelpers";

export const listEmployerInterviews = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const result = await interviewService.listInterviews(user.id, req.query);
    sendSuccess(res, "Interviews retrieved successfully", result);
  } catch (error) {
    next(error);
  }
};

export const scheduleInterview = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const interview = await interviewService.scheduleInterview(
      user.id,
      req.body
    );
    sendSuccess(res, "Interview scheduled successfully", interview, 201);
  } catch (error) {
    next(error);
  }
};

export const rescheduleInterview = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Interview ID");
    const interview = await interviewService.rescheduleInterview(
      user.id,
      id,
      req.body
    );
    sendSuccess(res, "Interview updated successfully", interview);
  } catch (error) {
    next(error);
  }
};

export const completeInterview = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Interview ID");
    const interview = await interviewService.completeInterview(user.id, id);
    sendSuccess(res, "Interview marked as completed", interview);
  } catch (error) {
    next(error);
  }
};

export const cancelInterview = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Interview ID");
    const interview = await interviewService.cancelInterview(
      user.id,
      id,
      req.body
    );
    sendSuccess(res, "Interview cancelled", interview);
  } catch (error) {
    next(error);
  }
};

