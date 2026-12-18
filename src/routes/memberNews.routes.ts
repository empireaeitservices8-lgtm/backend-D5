import { Router } from "express";
import {
  listMemberPublishedNews,
  listMyNewsSubmissions,
  createMemberNewsSubmission,
  updateMemberNewsSubmission,
  submitMemberNewsForApproval,
  listNewsBookmarks,
  bookmarkNewsArticle,
  removeNewsBookmark,
} from "../controllers/memberNews.controller";
import { authenticate } from "../middleware/auth.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";
import { uploadNewsCoverImage } from "../middleware/upload.middleware";

const router = Router();

router.use(authenticate);
router.use(csrfProtection);

router.get("/feed", listMemberPublishedNews);
router.get("/bookmarks", listNewsBookmarks);
router.post("/:id/bookmark", bookmarkNewsArticle);
router.delete("/:id/bookmark", removeNewsBookmark);

router.get("/submissions", listMyNewsSubmissions);
router.post("/submissions", uploadNewsCoverImage, createMemberNewsSubmission);
router.patch("/submissions/:id", uploadNewsCoverImage, updateMemberNewsSubmission);
router.post("/submissions/:id/submit", submitMemberNewsForApproval);

export default router;

