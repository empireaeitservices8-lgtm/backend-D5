import { Router } from "express";
import {
  listEmployerApplications,
  getEmployerApplicationById,
  updateEmployerApplicationStatus,
  updateEmployerApplicationNotes,
  downloadCandidateResume,
  downloadCandidateCredential,
} from "../controllers/employerApplication.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/role.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";

const router = Router();

router.use(authenticate);
router.use(authorize("EMPLOYER"));
router.use(csrfProtection);

router.get("/", listEmployerApplications);
router.get("/:id", getEmployerApplicationById);
router.get("/:id/resume", downloadCandidateResume);
router.get("/:id/credentials/:docId/download", downloadCandidateCredential);
router.patch("/:id/status", updateEmployerApplicationStatus);
router.patch("/:id/notes", updateEmployerApplicationNotes);

export default router;

