import type { Response } from "express";

export function sendSuccess<T>(
  res: Response,
  message: string,
  data: T,
  statusCode: number = 200
) {
  return res.status(statusCode).json({
    success: true,
    message,
    data,
  });
}

export function sendError(
  res: Response,
  message: string,
  statusCode: number = 500
) {
  return res.status(statusCode).json({
    success: false,
    message,
    data: null,
  });
}