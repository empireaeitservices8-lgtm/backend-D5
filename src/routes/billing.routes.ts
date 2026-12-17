import { Router } from "express";
import {
  listBillingPlans,
  getMySubscription,
  listMyPayments,
  testCheckout,
} from "../controllers/billing.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/role.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";

const router = Router();

router.use(authenticate);
router.use(authorize("JOB_SEEKER", "EMPLOYER"));
router.use(csrfProtection);

router.get("/plans", listBillingPlans);
router.get("/subscription", getMySubscription);
router.get("/payments", listMyPayments);
router.post("/checkout", testCheckout);

export default router;

