import { Router } from "express";

import {
  getProfile,
  updateProfile,
} from "../controllers/profile.controller";

import {
  updateProfileImage,
} from "../controllers/profileImage.controller";

import { authenticate } from "../middleware/auth.middleware";
import { authorize } from "../middleware/role.middleware";
import { csrfProtection } from "../middleware/csrf.middleware";

import {
  uploadProfileImage,
} from "../middleware/upload.middleware";

const router = Router();

// Authentication and authorization

router.use(authenticate);
router.use(authorize("JOB_SEEKER"));
router.use(csrfProtection);

// Get profile

router.get("/", getProfile);

// Update profile

router.put("/", updateProfile);

// Upload profile image

router.post(
  "/image",
  uploadProfileImage,
  updateProfileImage
);

export default router;