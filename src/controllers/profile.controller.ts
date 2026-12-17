import {
  Request,
  Response,
  NextFunction,
} from "express";

import { profileService } from "../services/profile.service";
import { sendSuccess } from "../utils/apiResponse";
import { AppError } from "../utils/AppError";

export const getProfile = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }

    const profile = await profileService.getProfile(
      req.user.id
    );

    sendSuccess(
      res,
      "Profile fetched successfully",
      profile,
      200
    );
  } catch (error) {
    next(error);
  }
};

export const updateProfile = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }

    const profile = await profileService.updateProfile(
      req.user.id,
      req.body
    );

    sendSuccess(
      res,
      "Profile updated successfully",
      profile,
      200
    );
  } catch (error) {
    next(error);
  }
};