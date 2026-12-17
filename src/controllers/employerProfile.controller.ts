import type { Request, Response, NextFunction } from "express";
import { employerProfileService } from "../services/employerProfile.service";
import { sendSuccess } from "../utils/apiResponse";
import { getAuthUser } from "../utils/requestHelpers";

export const getEmployerProfile = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const profile = await employerProfileService.getProfile(user.id);
    sendSuccess(res, "Employer profile retrieved successfully", profile);
  } catch (error) {
    next(error);
  }
};

export const updateEmployerProfile = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const profile = await employerProfileService.updateProfile(
      user.id,
      req.body
    );
    sendSuccess(res, "Employer profile updated successfully", profile);
  } catch (error) {
    next(error);
  }
};

export const uploadEmployerLogoImage = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const profile = await employerProfileService.uploadLogo(
      user.id,
      req.file
    );
    sendSuccess(res, "Organization logo uploaded successfully", profile);
  } catch (error) {
    next(error);
  }
};

export const uploadEmployerCoverImage = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = getAuthUser(req);
    const profile = await employerProfileService.uploadCover(
      user.id,
      req.file
    );
    sendSuccess(res, "Organization cover uploaded successfully", profile);
  } catch (error) {
    next(error);
  }
};

