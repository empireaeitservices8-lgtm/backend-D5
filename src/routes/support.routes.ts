import { Router } from "express";
import {
  createSupportTicket,
  listMySupportTickets,
  getMySupportTicket,
  replyMySupportTicket,
} from "../controllers/support.controller";
import { authenticate } from "../middleware/auth.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";

const router = Router();

router.use(authenticate);
router.use(csrfProtection);

router.get("/tickets", listMySupportTickets);
router.post("/tickets", createSupportTicket);
router.get("/tickets/:id", getMySupportTicket);
router.post("/tickets/:id/messages", replyMySupportTicket);

export default router;

