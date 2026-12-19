import type { Request, Response, NextFunction } from "express";
import { employerVerificationService } from "../services/employerVerification.service";
import { sendSuccess } from "../utils/apiResponse";
import { getAuthUser, getParamId } from "../utils/requestHelpers";
import { streamPrivateFile } from "../utils/storage";

export const listEmployerVerificationDocs = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const data = await employerVerificationService.listDocuments(user.id);
    sendSuccess(res, "Verification documents retrieved", data);
  } catch (error) {
    next(error);
  }
};

export const submitEmployerVerificationDoc = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const doc = await employerVerificationService.submitDocument(
      user.id,
      req.body,
      req.file
    );
    sendSuccess(res, "Verification document submitted", doc, 201);
  } catch (error) {
    next(error);
  }
};

export const resubmitEmployerVerificationDoc = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Document ID");
    const doc = await employerVerificationService.resubmitDocument(
      user.id,
      id,
      req.body,
      req.file
    );
    sendSuccess(res, "Verification document resubmitted", doc);
  } catch (error) {
    next(error);
  }
};

export const deleteEmployerVerificationDoc = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Document ID");
    await employerVerificationService.deleteDocument(user.id, id);
    sendSuccess(res, "Verification document deleted", null);
  } catch (error) {
    next(error);
  }
};

export const downloadEmployerVerificationDoc = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const id = getParamId(req, "id", "Document ID");
    const doc = await employerVerificationService.getDownloadForOwner(
      user.id,
      id
    );
    await streamPrivateFile(res, {
      storagePath: doc.storagePath,
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      inline: req.query.preview === "true",
      missingMessage:
        "Employer verification document is unavailable on the server. Please re-upload the document.",
    });
  } catch (error) {
    next(error);
  }
};

