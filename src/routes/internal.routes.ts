import crypto from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import { schedulerService } from "../services/scheduler.service";
import { AppError } from "../utils/AppError";

const router = Router();

function extractCronToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  const headerToken = req.headers["x-cron-secret"];
  if (typeof headerToken === "string" && headerToken.trim()) {
    return headerToken.trim();
  }

  return null;
}

function timingSafeMatches(expected: string, provided: string): boolean {
  const expectedBuf = Buffer.from(expected, "utf8");
  const providedBuf = Buffer.from(provided, "utf8");
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

router.post(
  "/cron/run",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const configuredSecret = process.env.CRON_SECRET?.trim();
      if (!configuredSecret || configuredSecret.length < 16) {
        throw new AppError(
          "External scheduler trigger is not configured (CRON_SECRET missing).",
          503
        );
      }

      const provided = extractCronToken(req);
      if (!provided || !timingSafeMatches(configuredSecret, provided)) {
        throw new AppError("Unauthorized cron trigger.", 401);
      }

      const summary = await schedulerService.runScheduledTasks();
      res.status(200).json({
        success: true,
        message: "Scheduled background tasks completed.",
        data: summary,
      });
    } catch (error) {
      next(error);
    }
  }
);

export default router;

