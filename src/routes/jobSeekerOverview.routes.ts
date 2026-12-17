import { Router } from "express";
import { getJobSeekerOverview } from "../controllers/dashboardOverview.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/role.middleware";

const router = Router();

router.use(authenticate);
router.use(authorize("JOB_SEEKER"));

router.get("/", getJobSeekerOverview);

export default router;

