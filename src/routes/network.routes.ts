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
  getNetworkSuggestions,
  listFeed,
  createFeedPost,
  updateFeedPost,
  deleteFeedPost,
  togglePostLike,
  listPostComments,
  createPostComment,
  updatePostComment,
  deletePostComment,
  shareFeedPost,
  listGroups,
  getGroupDetails,
  joinGroup,
  leaveGroup,
  reportNetworkContent,
} from "../controllers/network.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/role.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";
import { uploadNetworkPostImage } from "../middleware/upload.middleware";

const router = Router();

router.use(authenticate);
router.use(authorize("JOB_SEEKER"));
router.use(csrfProtection);

router.get("/professionals", listProfessionals);
router.get("/suggestions", getNetworkSuggestions);
router.get("/summary", getNetworkSummary);
router.get("/connections", listConnections);
router.delete("/connections/:id", removeConnection);
router.get("/requests/received", getReceivedRequests);
router.get("/requests/sent", getSentRequests);
router.post("/requests", sendConnectionRequest);
router.patch("/requests/:id/respond", respondToConnectionRequest);
router.patch("/requests/:id/cancel", cancelConnectionRequest);

// Feed, reactions, comments, shares & reports
router.get("/feed", listFeed);
router.post("/posts", uploadNetworkPostImage, createFeedPost);
router.patch("/posts/:id", updateFeedPost);
router.delete("/posts/:id", deleteFeedPost);
router.post("/posts/:id/like", togglePostLike);
router.get("/posts/:id/comments", listPostComments);
router.post("/posts/:id/comments", createPostComment);
router.patch("/comments/:id", updatePostComment);
router.delete("/comments/:id", deletePostComment);
router.post("/posts/:id/share", shareFeedPost);
router.post("/reports", reportNetworkContent);

// Specialty Groups
router.get("/groups", listGroups);
router.get("/groups/:id", getGroupDetails);
router.post("/groups/:id/join", joinGroup);
router.delete("/groups/:id/leave", leaveGroup);

export default router;

