import { Router } from "express";
import {
  listProfessionals,
  getNetworkSummary,
  listConnections,
  getReceivedRequests,
  getSentRequests,
  sendConnectionRequest,
  respondToConnectionRequest,
  cancelConnectionRequest,
  removeConnection,
} from "../controllers/network.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/role.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";

const router = Router();

router.use(authenticate);
router.use(authorize("JOB_SEEKER"));
router.use(csrfProtection);

router.get("/professionals", listProfessionals);
router.get("/summary", getNetworkSummary);
router.get("/connections", listConnections);
router.delete("/connections/:id", removeConnection);
router.get("/requests/received", getReceivedRequests);
router.get("/requests/sent", getSentRequests);
router.post("/requests", sendConnectionRequest);
router.patch("/requests/:id/respond", respondToConnectionRequest);
router.patch("/requests/:id/cancel", cancelConnectionRequest);

export default router;

