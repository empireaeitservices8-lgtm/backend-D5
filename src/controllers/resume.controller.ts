import type { Request, Response, NextFunction } from "express";
import { resumeService } from "../services/resume.service";
import { sendSuccess } from "../utils/apiResponse";
import { getAuthUser, getParamId } from "../utils/requestHelpers";
import { streamPrivateFile } from "../utils/storage";

export const listResumes = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const resumes = await resumeService.listResumes(user.id);
    sendSuccess(res, "Resumes retrieved successfully", resumes);
  } catch (error) {
    next(error);
  }
};

export const getResumeDetails = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Resume ID");
    const resume = await resumeService.getResumeById(user.id, id);
    sendSuccess(res, "Resume retrieved successfully", resume);
  } catch (error) {
    next(error);
  }
};

export const uploadResume = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const resume = await resumeService.uploadResume(
      user.id,
      req.body,
      req.file
    );
    sendSuccess(res, "Resume uploaded successfully", resume, 201);
  } catch (error) {
    next(error);
  }
};

export const updateResume = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Resume ID");
    const resume = await resumeService.updateResume(user.id, id, req.body);
    sendSuccess(res, "Resume updated successfully", resume);
  } catch (error) {
    next(error);
  }
};

export const setDefaultResume = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Resume ID");
    const resume = await resumeService.setDefaultResume(user.id, id);
    sendSuccess(res, "Default resume updated", resume);
  } catch (error) {
    next(error);
  }
};

export const deleteResume = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Resume ID");
    await resumeService.deleteResume(user.id, id);
    sendSuccess(res, "Resume deleted successfully", null);
  } catch (error) {
    next(error);
  }
};

export const downloadResume = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Resume ID");
    const resume = await resumeService.getResumeDownload(user.id, id);
    await streamPrivateFile(res, {
      storagePath: resume.storagePath,
      fileName: resume.fileName,
      mimeType: resume.mimeType,
      inline: req.query.preview === "true",
    });
  } catch (error) {
    next(error);
  }
};

