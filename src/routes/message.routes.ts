import { Router } from "express";
import {
  listConversations,
  getMessageSummary,
  createConversation,
  getConversationDetails,
  getConversationMessages,
  sendConversationMessage,
  markConversationRead,
  markAllConversationsRead,
} from "../controllers/message.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/role.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";

const router = Router();

router.use(authenticate);
router.use(authorize("JOB_SEEKER", "EMPLOYER"));
router.use(csrfProtection);

router.get("/", listConversations);
router.get("/summary", getMessageSummary);
router.post("/", createConversation);
router.patch("/read-all", markAllConversationsRead);
router.get("/:id", getConversationDetails);
router.get("/:id/messages", getConversationMessages);
router.post("/:id/messages", sendConversationMessage);
router.patch("/:id/read", markConversationRead);

export default router;

