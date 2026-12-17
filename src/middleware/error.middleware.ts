import type {
  Request,
  Response,
  NextFunction,
} from "express";

import { ZodError } from "zod";

import { AppError } from "../utils/AppError";
import { env } from "../config/env";

export function errorHandler(
  error: unknown,
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (error instanceof ZodError) {
    res.status(400).json({
      success: false,
      message: "Validation failed",
      errors: error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
      data: null,
    });

    return;
  }

  if (error instanceof AppError) {
    res.status(error.statusCode).json({
      success: false,
      message: error.message,
      data: null,
    });

    return;
  }

  const requestError = error as {
    type?: string;
  } | null;

  if (requestError?.type === "entity.parse.failed") {
    res.status(400).json({
      success: false,
      message: "Invalid JSON request body",
      data: null,
    });

    return;
  }

  if (requestError?.type === "entity.too.large") {
    res.status(413).json({
      success: false,
      message: "Request body is too large",
      data: null,
    });

    return;
  }

  console.error("Unhandled server error:", error);

  res.status(500).json({
    success: false,
    message:
      env.NODE_ENV === "development" &&
      error instanceof Error
        ? error.message
        : "Internal server error",
    data: null,
  });
}