
import { Router } from "express";

import {
  createJob,
  getEmployerJobs,
  getEmployerJobById,
  updateJob,
  deleteJob,
  publishJob,
  pauseJob,
  reopenJob,
  closeJob,
  archiveJob,
  getJobStatistics,
} from "../controllers/job.controller";

import {
  authenticate,
} from "../middleware/auth.middleware";

import {
  authorize,
} from "../middleware/role.middleware";

import {
  csrfProtection,
} from "../middleware/csrf.middleware";

const router = Router();

// ==========================================
// AUTHENTICATION AND AUTHORIZATION
// ==========================================

router.use(authenticate);

router.use(authorize("EMPLOYER"));

router.use(csrfProtection);

// ==========================================
// JOB STATISTICS
// ==========================================

// Register static routes before /:id.

router.get(
  "/statistics",
  getJobStatistics
);

// ==========================================
// JOB CRUD OPERATIONS
// ==========================================

// Create job

router.post(
  "/",
  createJob
);

// Get all employer jobs

router.get(
  "/",
  getEmployerJobs
);

// Get single job

router.get(
  "/:id",
  getEmployerJobById
);

// Update job

router.put(
  "/:id",
  updateJob
);

// Delete unpublished draft

router.delete(
  "/:id",
  deleteJob
);

// ==========================================
// JOB STATUS MANAGEMENT
// ==========================================

// Publish job

router.patch(
  "/:id/publish",
  publishJob
);

// Pause job

router.patch(
  "/:id/pause",
  pauseJob
);

// Reopen paused job

router.patch(
  "/:id/reopen",
  reopenJob
);

// Close job

router.patch(
  "/:id/close",
  closeJob
);

// Archive job

router.patch(
  "/:id/archive",
  archiveJob
);

export default router;
