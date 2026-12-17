
import { Router } from "express";

import {
  getJobs,
  getJobById,
} from "../controllers/jobSeekerJob.controller";

import {
  authenticate,
} from "../middleware/auth.middleware";

import {
  authorize,
} from "../middleware/role.middleware";

const router = Router();

// ==========================================
// AUTHENTICATION AND AUTHORIZATION
// ==========================================

router.use(authenticate);

router.use(authorize("JOB_SEEKER"));

// ==========================================
// JOB SEARCH AND DETAILS
// ==========================================

router.get(
  "/",
  getJobs
);

router.get(
  "/:id",
  getJobById
);

export default router;
