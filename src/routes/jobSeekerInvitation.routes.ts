import { Router } from "express";
import {
  listJobSeekerInvitations,
  getJobSeekerInvitationDetails,
  respondToJobInvitation,
  markJobInvitationRead,
  markAllJobInvitationsRead,
} from "../controllers/talent.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/role.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";

const router = Router();

router.use(authenticate);
router.use(authorize("JOB_SEEKER"));
router.use(csrfProtection);

router.get("/", listJobSeekerInvitations);
router.patch("/read-all", markAllJobInvitationsRead);
router.get("/:id", getJobSeekerInvitationDetails);
router.patch("/:id/respond", respondToJobInvitation);
router.patch("/:id/read", markJobInvitationRead);

export default router;

