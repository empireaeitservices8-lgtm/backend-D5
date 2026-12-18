import { Router } from "express";
import { reportPublicReview } from "../controllers/portfolioReview.controller";
import { authenticate } from "../middleware/auth.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";

const router = Router();

router.use(authenticate);
router.use(csrfProtection);

router.post("/:id/report", reportPublicReview);

export default router;

