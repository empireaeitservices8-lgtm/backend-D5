import type {
  Request,
  Response,
} from "express";

import { sendSuccess } from "../utils/apiResponse";
import { env } from "../config/env";
import { pingDatabase } from "../config/database";

export async function getHealth(
  _req: Request,
  res: Response
) {
  const databaseConnected = await pingDatabase();

  return sendSuccess(
    res,
    databaseConnected
      ? "D5 Connect API is running"
      : "D5 Connect API is running with database unavailable",
    {
      service: "D5 Connect Backend",
      version: "1.0.0",
      status: databaseConnected ? "healthy" : "degraded",
      database: databaseConnected ? "connected" : "disconnected",
      environment: env.NODE_ENV,
      timestamp: new Date().toISOString(),
      uptime: Math.floor(process.uptime()),
    },
    databaseConnected ? 200 : 503
  );
}