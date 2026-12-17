import { Router } from "express";
import {
  applyForJob,
  listApplications,
  getAppliedJobIds,
  getApplicationById,
  withdrawApplication,
  downloadApplicationResume,
} from "../controllers/application.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/role.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";

const router = Router();

router.use(authenticate);
router.use(authorize("JOB_SEEKER"));
router.use(csrfProtection);

router.get("/", listApplications);
router.get("/job-ids", getAppliedJobIds);
router.post("/", applyForJob);
router.get("/:id", getApplicationById);
router.get("/:id/resume", downloadApplicationResume);
router.patch("/:id/withdraw", withdrawApplication);

export default router;

