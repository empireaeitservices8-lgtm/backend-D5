
import type {
  Request,
  Response,
  NextFunction,
} from "express";

import type {
  UserRole,
} from "../generated/prisma/client";

import { AppError } from "../utils/AppError";

export const authorize = (
  ...allowedRoles: UserRole[]
) => {
  return (
    req: Request,
    _res: Response,
    next: NextFunction
  ): void => {
    if (!req.user) {
      return next(
        new AppError("Authentication required.", 401)
      );
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(
          "You do not have permission to access this resource.",
          403
        )
      );
    }

    next();
  };
};
