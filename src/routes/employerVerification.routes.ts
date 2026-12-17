import { Router } from "express";
import {
  listEmployerVerificationDocs,
  submitEmployerVerificationDoc,
  resubmitEmployerVerificationDoc,
  deleteEmployerVerificationDoc,
  downloadEmployerVerificationDoc,
} from "../controllers/employerVerification.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/role.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";
import { uploadVerificationDoc } from "../middleware/upload.middleware";

const router = Router();

router.use(authenticate);
router.use(authorize("EMPLOYER"));
router.use(csrfProtection);

router.get("/", listEmployerVerificationDocs);
router.post("/", uploadVerificationDoc, submitEmployerVerificationDoc);
router.get("/:id/download", downloadEmployerVerificationDoc);
router.patch("/:id/resubmit", uploadVerificationDoc, resubmitEmployerVerificationDoc);
router.delete("/:id", deleteEmployerVerificationDoc);

export default router;

