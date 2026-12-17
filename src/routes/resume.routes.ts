import { Router } from "express";
import {
  listResumes,
  getResumeDetails,
  uploadResume,
  updateResume,
  setDefaultResume,
  deleteResume,
  downloadResume,
} from "../controllers/resume.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/role.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";
import { uploadResumeFile } from "../middleware/upload.middleware";

const router = Router();

router.use(authenticate);
router.use(authorize("JOB_SEEKER"));
router.use(csrfProtection);

router.get("/", listResumes);
router.post("/", uploadResumeFile, uploadResume);
router.get("/:id", getResumeDetails);
router.get("/:id/download", downloadResume);
router.patch("/:id", updateResume);
router.patch("/:id/default", setDefaultResume);
router.delete("/:id", deleteResume);

export default router;

