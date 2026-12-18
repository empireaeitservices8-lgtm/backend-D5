import { Router } from "express";
import {
  listConversations,
  getMessageSummary,
  createConversation,
  getConversationDetails,
  getConversationMessages,
  sendConversationMessage,
  downloadMessageAttachment,
  markConversationRead,
  markAllConversationsRead,
  checkEmployerMessagingEligibility,
  listShortlistedCandidatesForMessages,
  blockConversationParticipant,
  unblockConversationParticipant,
  reportConversationParticipant,
} from "../controllers/message.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/role.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";
import { uploadChatAttachment } from "../middleware/upload.middleware";

const router = Router();

router.use(authenticate);
router.use(authorize("JOB_SEEKER", "EMPLOYER"));
router.use(csrfProtection);

router.get("/", listConversations);
router.get("/summary", getMessageSummary);
router.get(
  "/employer-eligibility/:employerId",
  authorize("JOB_SEEKER"),
  checkEmployerMessagingEligibility
);
router.get(
  "/shortlisted-candidates",
  authorize("EMPLOYER"),
  listShortlistedCandidatesForMessages
);
router.post("/", createConversation);
router.patch("/read-all", markAllConversationsRead);
router.get("/:id", getConversationDetails);
router.get("/:id/messages", getConversationMessages);
router.post("/:id/messages", uploadChatAttachment, sendConversationMessage);
router.get("/:id/messages/:messageId/attachment", downloadMessageAttachment);
router.patch("/:id/read", markConversationRead);
router.post("/:id/block", blockConversationParticipant);
router.delete("/:id/block", unblockConversationParticipant);
router.post("/:id/report", reportConversationParticipant);

export default router;

