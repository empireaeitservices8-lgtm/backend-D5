
import type {
  Request,
  Response,
  NextFunction,
} from "express";

import { jobService } from "../services/job.service";

import { AppError } from "../utils/AppError";

import { sendSuccess } from "../utils/apiResponse";

// ==========================================
// HELPER: AUTHENTICATED USER
// ==========================================

const getUserId = (req: Request): string => {
  if (!req.user) {
    throw new AppError(
      "Authentication required",
      401
    );
  }

  return req.user.id;
};

// ==========================================
// HELPER: GET JOB ID
// ==========================================

const getJobId = (req: Request): string => {
  const id = req.params.id;

  if (typeof id !== "string" || !id.trim()) {
    throw new AppError(
      "Job ID is required",
      400
    );
  }

  return id;
};

// ==========================================
// 1. CREATE JOB
// POST /employer/jobs
// ==========================================

export const createJob = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = getUserId(req);

    const job = await jobService.createJob(
      userId,
      req.body
    );

    sendSuccess(
      res,
      "Job created successfully",
      job,
      201
    );
  } catch (error) {
    next(error);
  }
};

// ==========================================
// 2. GET EMPLOYER JOBS
// GET /employer/jobs
// ==========================================

export const getEmployerJobs = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = getUserId(req);

    const result =
      await jobService.getEmployerJobs(
        userId,
        req.query
      );

    sendSuccess(
      res,
      "Jobs fetched successfully",
      result,
      200
    );
  } catch (error) {
    next(error);
  }
};

// ==========================================
// 3. GET SINGLE JOB
// GET /employer/jobs/:id
// ==========================================

export const getEmployerJobById = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = getUserId(req);
    const jobId = getJobId(req);

    const job =
      await jobService.getEmployerJobById(
        userId,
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

// ==========================================
// 4. UPDATE JOB
// PUT /employer/jobs/:id
// ==========================================

export const updateJob = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = getUserId(req);
    const jobId = getJobId(req);

    const job = await jobService.updateJob(
      userId,
      jobId,
      req.body
    );

    sendSuccess(
      res,
      "Job updated successfully",
      job,
      200
    );
  } catch (error) {
    next(error);
  }
};

// ==========================================
// 5. DELETE DRAFT JOB
// DELETE /employer/jobs/:id
// ==========================================

export const deleteJob = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = getUserId(req);
    const jobId = getJobId(req);

    const result = await jobService.deleteJob(
      userId,
      jobId
    );

    sendSuccess(
      res,
      "Draft job deleted successfully",
      result,
      200
    );
  } catch (error) {
    next(error);
  }
};

// ==========================================
// 6. PUBLISH JOB
// PATCH /employer/jobs/:id/publish
// ==========================================

export const submitJob = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = getUserId(req);
    const jobId = getJobId(req);

    const job = await jobService.submitJob(userId, jobId);

    sendSuccess(
      res,
      "Your job has been submitted for Admin approval.",
      job,
      200
    );
  } catch (error) {
    next(error);
  }
};

export const withdrawJobSubmission = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = getUserId(req);
    const jobId = getJobId(req);

    const job = await jobService.withdrawSubmission(userId, jobId);

    sendSuccess(
      res,
      "Job submission withdrawn and reserved quota released.",
      job,
      200
    );
  } catch (error) {
    next(error);
  }
};

export const getEmployerJobModerationLogs = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = getUserId(req);
    const jobId = getJobId(req);

    const logs = await jobService.getModerationLogs(userId, jobId);

    sendSuccess(res, "Job moderation logs retrieved", logs, 200);
  } catch (error) {
    next(error);
  }
};

export const publishJob = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = getUserId(req);
    const jobId = getJobId(req);

    const job = await jobService.publishJob(
      userId,
      jobId
    );

    sendSuccess(
      res,
      "Your job has been submitted for Admin approval.",
      job,
      200
    );
  } catch (error) {
    next(error);
  }
};

// ==========================================
// 7. PAUSE JOB
// PATCH /employer/jobs/:id/pause
// ==========================================

export const pauseJob = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = getUserId(req);
    const jobId = getJobId(req);

    const job = await jobService.pauseJob(
      userId,
      jobId
    );

    sendSuccess(
      res,
      "Job paused successfully",
      job,
      200
    );
  } catch (error) {
    next(error);
  }
};

// ==========================================
// 8. REOPEN JOB
// PATCH /employer/jobs/:id/reopen
// ==========================================

export const reopenJob = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = getUserId(req);
    const jobId = getJobId(req);

    const job = await jobService.reopenJob(
      userId,
      jobId
    );

    sendSuccess(
      res,
      "Job reopened successfully",
      job,
      200
    );
  } catch (error) {
    next(error);
  }
};

// ==========================================
// 9. CLOSE JOB
// PATCH /employer/jobs/:id/close
// ==========================================

export const closeJob = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = getUserId(req);
    const jobId = getJobId(req);

    const job = await jobService.closeJob(
      userId,
      jobId
    );

    sendSuccess(
      res,
      "Job closed successfully",
      job,
      200
    );
  } catch (error) {
    next(error);
  }
};

// ==========================================
// 10. ARCHIVE JOB
// PATCH /employer/jobs/:id/archive
// ==========================================

export const archiveJob = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = getUserId(req);
    const jobId = getJobId(req);

    const job = await jobService.archiveJob(
      userId,
      jobId
    );

    sendSuccess(
      res,
      "Job archived successfully",
      job,
      200
    );
  } catch (error) {
    next(error);
  }
};

// ==========================================
// 11. GET JOB STATISTICS
// GET /employer/jobs/statistics
// ==========================================

export const getJobStatistics = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = getUserId(req);

    const statistics =
      await jobService.getJobStatistics(
        userId
      );

    sendSuccess(
      res,
      "Job statistics fetched successfully",
      statistics,
      200
    );
  } catch (error) {
    next(error);
  }
};
