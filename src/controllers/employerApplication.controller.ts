import type { Request, Response, NextFunction } from "express";
import { employerApplicationService } from "../services/employerApplication.service";
import { sendSuccess } from "../utils/apiResponse";
import { getAuthUser, getParamId } from "../utils/requestHelpers";
import { streamPrivateFile } from "../utils/storage";

export const listEmployerApplications = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const result = await employerApplicationService.listApplications(
      user.id,
      req.query
    );
    sendSuccess(res, "Applications retrieved successfully", result);
  } catch (error) {
    next(error);
  }
};

export const getEmployerApplicationById = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Application ID");
    const result = await employerApplicationService.getApplicationById(
      user.id,
      id
    );
    sendSuccess(res, "Application details retrieved successfully", result);
  } catch (error) {
    next(error);
  }
};

export const updateEmployerApplicationStatus = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Application ID");
    const result = await employerApplicationService.updateStatus(
      user.id,
      id,
      req.body
    );
    sendSuccess(res, "Application status updated successfully", result);
  } catch (error) {
    next(error);
  }
};

export const updateEmployerApplicationNotes = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Application ID");
    const result = await employerApplicationService.updateNotes(
      user.id,
      id,
      req.body
    );
    sendSuccess(res, "Employer notes updated successfully", result);
  } catch (error) {
    next(error);
  }
};

export const downloadCandidateResume = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Application ID");
    const resume =
      await employerApplicationService.getCandidateResumeSnapshot(
        user.id,
        id
      );
    await streamPrivateFile(res, {
      ...resume,
      inline: req.query.preview === "true",
      missingMessage:
        "Resume file is not available on the server. Please ask the candidate to re-upload their resume.",
    });
  } catch (error) {
    next(error);
  }
};

export const downloadCandidateCredential = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Application ID");
    const docId = getParamId(req, "docId", "Document ID");
    const doc = await employerApplicationService.getCandidateCredentialDocument(
      user.id,
      id,
      docId
    );
    await streamPrivateFile(res, {
      ...doc,
      inline: req.query.preview === "true",
      missingMessage:
        "Applicant credential file is not available on the server.",
    });
  } catch (error) {
    next(error);
  }
};

