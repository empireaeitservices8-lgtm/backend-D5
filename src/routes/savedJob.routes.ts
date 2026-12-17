import { Router } from "express";
import {
  listSavedJobs,
  getSavedJobIds,
  saveJob,
  removeSavedJob,
} from "../controllers/savedJob.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/role.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";

const router = Router();

router.use(authenticate);
router.use(authorize("JOB_SEEKER"));
router.use(csrfProtection);

router.get("/", listSavedJobs);
router.get("/ids", getSavedJobIds);
router.post("/:jobId", saveJob);
router.delete("/:jobId", removeSavedJob);

export default router;

