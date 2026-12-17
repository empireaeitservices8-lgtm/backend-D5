
import type {
  Request,
  Response,
  NextFunction,
} from "express";

import { env } from "../config/env";
import { AppError } from "../utils/AppError";

export const csrfProtection = (
  req: Request,
  _res: Response,
  next: NextFunction
): void => {
  const safeMethods = ["GET", "HEAD", "OPTIONS"];

  if (safeMethods.includes(req.method)) {
    return next();
  }

  const origin = req.get("origin");
  const referer = req.get("referer");

  const allowedOrigin = new URL(
    env.FRONTEND_URL
  ).origin;

  const allowedOrigins = new Set<string>([
    allowedOrigin,
    ...(env.NODE_ENV === "development"
      ? [
          "http://localhost:3000",
          "http://localhost:3001",
          "http://localhost:3002",
          "http://localhost:3003",
          "http://127.0.0.1:3000",
          "http://127.0.0.1:3001",
          "http://127.0.0.1:3002",
        ]
      : []),
  ]);

  try {
    if (origin) {
      if (!allowedOrigins.has(origin)) {
        return next(
          new AppError("Invalid request origin.", 403)
        );
      }

      return next();
    }

    if (referer) {
      if (!allowedOrigins.has(new URL(referer).origin)) {
        return next(
          new AppError("Invalid request origin.", 403)
        );
      }

      return next();
    }
  } catch {
    return next(
      new AppError("Invalid request origin.", 403)
    );
  }

  // Allow local Postman testing in development.
  if (env.NODE_ENV === "development") {
    return next();
  }

  return next(
    new AppError("Request origin is required.", 403)
  );
};
