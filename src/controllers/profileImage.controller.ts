import {
  Request,
  Response,
  NextFunction,
} from "express";

import { profileImageService } from "../services/profileImage.service";
import { sendSuccess } from "../utils/apiResponse";
import { AppError } from "../utils/AppError";

export const updateProfileImage = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }

    if (!req.file) {
      throw new AppError(
        "Please select a profile image",
        400
      );
    }

    const profile =
      await profileImageService.uploadImage(
        req.user.id,
        req.file
      );

    sendSuccess(
      res,
      "Profile image uploaded successfully",
      profile,
      200
    );
  } catch (error) {
    next(error);
  }
};