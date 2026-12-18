import { Router } from "express";
import {
  searchEmployerTalent,
  getEmployerTalentProfile,
  listEmployerSavedSearches,
  createEmployerSavedSearch,
  updateEmployerSavedSearch,
  deleteEmployerSavedSearch,
  executeEmployerSavedSearch,
  listSavedCandidates,
  saveCandidate,
  removeSavedCandidate,
  sendEmployerInvitation,
  listEmployerInvitations,
} from "../controllers/talent.controller";
import {
  listEmployerReviews,
  createEmployerReview,
} from "../controllers/portfolioReview.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/role.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";

const router = Router();

router.use(authenticate);
router.use(authorize("EMPLOYER"));
router.use(csrfProtection);

router.get("/talent", searchEmployerTalent);
router.get("/talent/saved-searches", listEmployerSavedSearches);
router.post("/talent/saved-searches", createEmployerSavedSearch);
router.patch("/talent/saved-searches/:id", updateEmployerSavedSearch);
router.delete("/talent/saved-searches/:id", deleteEmployerSavedSearch);
router.get("/talent/saved-searches/:id/execute", executeEmployerSavedSearch);
router.get("/talent/:jobSeekerId", getEmployerTalentProfile);
router.get("/saved-candidates", listSavedCandidates);
router.post("/saved-candidates/:jobSeekerId", saveCandidate);
router.delete("/saved-candidates/:jobSeekerId", removeSavedCandidate);
router.get("/invitations", listEmployerInvitations);
router.post("/invitations", sendEmployerInvitation);
router.get("/reviews", listEmployerReviews);
router.post("/reviews", createEmployerReview);

export default router;

