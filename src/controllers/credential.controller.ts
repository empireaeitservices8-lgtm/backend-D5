import type { Request, Response, NextFunction } from "express";
import { credentialService } from "../services/credential.service";
import { sendSuccess } from "../utils/apiResponse";
import { getAuthUser, getParamId } from "../utils/requestHelpers";
import { streamPrivateFile } from "../utils/storage";

export const listCredentials = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const result = await credentialService.listForJobSeeker(user.id, req.query);
    sendSuccess(res, "Credentials retrieved successfully", result);
  } catch (error) {
    next(error);
  }
};

export const getVerificationSummary = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const result = await credentialService.getSummaryForJobSeeker(user.id);
    sendSuccess(res, "Verification summary retrieved", result);
  } catch (error) {
    next(error);
  }
};

export const getCredentialDetails = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Credential ID");
    const result = await credentialService.getDetailsForJobSeeker(user.id, id);
    sendSuccess(res, "Credential retrieved successfully", result);
  } catch (error) {
    next(error);
  }
};

export const submitCredential = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const result = await credentialService.submitCredential(
      user.id,
      req.body,
      req.file
    );
    sendSuccess(res, "Credential submitted successfully", result, 201);
  } catch (error) {
    next(error);
  }
};

export const resubmitCredential = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Credential ID");
    const result = await credentialService.resubmitCredential(
      user.id,
      id,
      req.body,
      req.file
    );
    sendSuccess(res, "Credential resubmitted successfully", result);
  } catch (error) {
    next(error);
  }
};

export const deleteCredential = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Credential ID");
    await credentialService.deleteCredential(user.id, id);
    sendSuccess(res, "Credential deleted successfully", null);
  } catch (error) {
    next(error);
  }
};

export const downloadCredential = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Credential ID");
    const doc = await credentialService.getDownloadForOwner(user.id, id);
    await streamPrivateFile(res, {
      storagePath: doc.storagePath,
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      inline: req.query.preview === "true",
      missingMessage:
        "Your credential document is unavailable on the server. Please re-upload the document.",
    });
  } catch (error) {
    next(error);
  }
};

