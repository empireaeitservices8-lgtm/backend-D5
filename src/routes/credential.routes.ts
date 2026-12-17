import { Router } from "express";
import {
  listCredentials,
  getVerificationSummary,
  getCredentialDetails,
  submitCredential,
  resubmitCredential,
  deleteCredential,
  downloadCredential,
} from "../controllers/credential.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/role.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";
import { uploadVerificationDoc } from "../middleware/upload.middleware";

const router = Router();

router.use(authenticate);
router.use(authorize("JOB_SEEKER"));
router.use(csrfProtection);

router.get("/summary", getVerificationSummary);
router.get("/", listCredentials);
router.post("/", uploadVerificationDoc, submitCredential);
router.get("/:id", getCredentialDetails);
router.get("/:id/download", downloadCredential);
router.patch("/:id/resubmit", uploadVerificationDoc, resubmitCredential);
router.delete("/:id", deleteCredential);

export default router;

