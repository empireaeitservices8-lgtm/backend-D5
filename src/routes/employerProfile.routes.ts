import { Router } from "express";
import {
  getEmployerProfile,
  updateEmployerProfile,
  uploadEmployerLogoImage,
  uploadEmployerCoverImage,
} from "../controllers/employerProfile.controller";
import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/role.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";
import {
  uploadEmployerLogo,
  uploadEmployerCover,
} from "../middleware/upload.middleware";

const router = Router();

router.use(authenticate);
router.use(authorize("EMPLOYER"));
router.use(csrfProtection);

router.get("/", getEmployerProfile);
router.put("/", updateEmployerProfile);
router.post("/logo", uploadEmployerLogo, uploadEmployerLogoImage);
router.post("/cover", uploadEmployerCover, uploadEmployerCoverImage);

export default router;

