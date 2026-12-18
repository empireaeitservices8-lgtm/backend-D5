
import { Router } from "express";

import {
  register,
  login,
  getCurrentUser,
  getSocketToken,
  logout,
  logoutAll,
  forgotPassword,
  resetPassword,
  changePassword,
  requestEmailVerification,
  verifyEmail,
  deactivateAccount,
} from "../controllers/auth.controller";

import {
  authenticate,
} from "../middleware/auth.middleware";

import {
  csrfProtection,
} from "../middleware/csrf.middleware";

import {
  authLimiter,
} from "../middleware/rateLimit.middleware";

const router = Router();

router.use(csrfProtection);

// Public routes

router.post(
  "/register",
  authLimiter,
  register
);

router.post(
  "/login",
  authLimiter,
  login
);

router.post(
  "/forgot-password",
  authLimiter,
  forgotPassword
);

router.post(
  "/reset-password",
  authLimiter,
  resetPassword
);

router.post(
  "/verify-email",
  authLimiter,
  verifyEmail
);

// Authenticated routes

router.get(
  "/me",
  authenticate,
  getCurrentUser
);

router.get(
  "/socket-token",
  authenticate,
  getSocketToken
);

router.post(
  "/change-password",
  authenticate,
  changePassword
);

router.post(
  "/request-verification",
  authenticate,
  requestEmailVerification
);

router.post(
  "/deactivate",
  authenticate,
  deactivateAccount
);

router.post(
  "/logout",
  logout
);

router.post(
  "/logout-all",
  authenticate,
  logoutAll
);

export default router;
