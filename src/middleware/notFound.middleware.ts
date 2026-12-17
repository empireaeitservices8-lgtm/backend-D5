import type {
  Request,
  Response,
  NextFunction,
} from "express";

import { AppError } from "../utils/AppError";

export function notFoundHandler(
  req: Request,
  _res: Response,
  next: NextFunction
) {
  next(
    new AppError(
      `Route not found: ${req.method} ${req.path}`,
      404
    )
  );
}