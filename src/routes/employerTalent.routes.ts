import { Router } from "express";
import {
  searchEmployerTalent,
  listSavedCandidates,
  saveCandidate,
  removeSavedCandidate,
  sendEmployerInvitation,
  listEmployerInvitations,
} from "../controllers/talent.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/role.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";

const router = Router();

router.use(authenticate);
router.use(authorize("EMPLOYER"));
router.use(csrfProtection);

router.get("/talent", searchEmployerTalent);
router.get("/saved-candidates", listSavedCandidates);
router.post("/saved-candidates/:jobSeekerId", saveCandidate);
router.delete("/saved-candidates/:jobSeekerId", removeSavedCandidate);
router.get("/invitations", listEmployerInvitations);
router.post("/invitations", sendEmployerInvitation);

export default router;

