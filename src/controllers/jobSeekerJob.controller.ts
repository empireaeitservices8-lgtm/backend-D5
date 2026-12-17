
import type {
  Request,
  Response,
  NextFunction,
} from "express";

import {
  jobSeekerJobService,
} from "../services/jobSeekerJob.service";

import { sendSuccess } from "../utils/apiResponse";

import { AppError } from "../utils/AppError";

// ==========================================
// 1. GET AVAILABLE JOBS
// ==========================================

export const getJobs = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const result =
      await jobSeekerJobService.getJobs(
        req.query
      );

    sendSuccess(
      res,
      "Available jobs fetched successfully",
      result,
      200
    );
  } catch (error) {
    next(error);
  }
};

// ==========================================
// 2. GET JOB DETAILS
// ==========================================

export const getJobById = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const jobId = req.params.id;

    if (
      typeof jobId !== "string" ||
      !jobId.trim()
    ) {
      throw new AppError(
        "Job ID is required",
        400
      );
    }

    const job =
      await jobSeekerJobService.getJobById(
        jobId
      );

    sendSuccess(
      res,
      "Job details fetched successfully",
      job,
      200
    );
  } catch (error) {
    next(error);
  }
};
