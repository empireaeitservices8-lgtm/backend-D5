
import type {
  Request,
  Response,
  NextFunction,
} from "express";

import { env } from "../config/env";
import { authService } from "../services/auth.service";
import { AppError } from "../utils/AppError";

import type {
  AuthenticatedUser,
} from "../types/auth.types";

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export const authenticate = async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const token = req.cookies?.[env.COOKIE_NAME];

    if (typeof token !== "string" || !token) {
      throw new AppError(
        "Authentication required. Please log in.",
        401
      );
    }

    req.user = await authService.validateSession(token);

    next();
  } catch (error) {
    next(error);
  }
};
