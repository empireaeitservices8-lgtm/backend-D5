import type { Request } from "express";
import type { AuthenticatedUser } from "../types/auth.types";
import { AppError } from "./AppError";

export function getAuthUser(req: Request): AuthenticatedUser {
  if (!req.user) {
    throw new AppError("Authentication required", 401);
  }

  return req.user;
}

export function getParamId(
  req: Request,
  paramName: string = "id",
  label: string = "Resource ID"
): string {
  const value = req.params[paramName];

  if (typeof value !== "string" || !value.trim()) {
    throw new AppError(`${label} is required`, 400);
  }

  return value.trim();
}

