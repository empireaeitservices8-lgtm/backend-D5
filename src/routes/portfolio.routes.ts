import { Router } from "express";
import {
  getMyPortfolio,
  createPortfolioItem,
  updatePortfolioItem,
  deletePortfolioItem,
  publishPortfolio,
} from "../controllers/portfolioReview.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/role.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";

const router = Router();

router.use(authenticate);
router.use(authorize("JOB_SEEKER"));
router.use(csrfProtection);

router.get("/", getMyPortfolio);
router.patch("/publish", publishPortfolio);
router.post("/items", createPortfolioItem);
router.patch("/items/:id", updatePortfolioItem);
router.delete("/items/:id", deletePortfolioItem);

export default router;

