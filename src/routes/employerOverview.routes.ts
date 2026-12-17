import { Router } from "express";
import {
  getEmployerOverview,
  getEmployerAnalytics,
} from "../controllers/dashboardOverview.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/role.middleware";

const router = Router();

router.use(authenticate);
router.use(authorize("EMPLOYER"));

router.get("/overview", getEmployerOverview);
router.get("/analytics", getEmployerAnalytics);

export default router;

