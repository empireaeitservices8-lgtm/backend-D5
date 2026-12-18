
import type {
  Request,
  Response,
  NextFunction,
  CookieOptions,
} from "express";

import { env } from "../config/env";
import { authService } from "../services/auth.service";
import { AppError } from "../utils/AppError";

import {
  registerSchema,
  loginSchema,
} from "../validators/auth.validator";

// ==========================================
// COOKIE CONFIGURATION
// ==========================================

const isProduction = env.NODE_ENV === "production";

const cookieOptions: CookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: env.COOKIE_SAME_SITE ?? (isProduction ? "none" : "lax"),
  path: "/",
};

const setAuthCookie = (
  res: Response,
  token: string,
  expiresAt: Date
): void => {
  res.cookie(env.COOKIE_NAME, token, {
    ...cookieOptions,
    expires: expiresAt,
  });
};

const clearAuthCookie = (
  res: Response
): void => {
  res.clearCookie(
    env.COOKIE_NAME,
    cookieOptions
  );
};

// ==========================================
// REGISTER
// ==========================================

export const register = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const payload = registerSchema.parse(req.body);

    const result = await authService.register(
      payload
    );

    setAuthCookie(
      res,
      result.token,
      result.expiresAt
    );

    res.status(201).json({
      success: true,
      message: "Registration successful",
      data: {
        user: result.user,
      },
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// LOGIN
// ==========================================

export const login = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const payload = loginSchema.parse(req.body);

    const result = await authService.login(
      payload
    );

    setAuthCookie(
      res,
      result.token,
      result.expiresAt
    );

    res.status(200).json({
      success: true,
      message: "Login successful",
      data: {
        user: result.user,
      },
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// GET CURRENT USER
// ==========================================

export const getCurrentUser = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError(
        "Authentication required.",
        401
      );
    }

    const user =
      await authService.getCurrentUser(
        req.user.id
      );

    res.status(200).json({
      success: true,
      message: "User fetched successfully",
      data: {
        user,
      },
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// LOGOUT
// ==========================================

export const logout = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const token = req.cookies?.[env.COOKIE_NAME];

    if (typeof token === "string" && token) {
      try {
        const user =
          await authService.validateSession(token);

        await authService.logout(
          user.sessionId,
          user.id
        );
      } catch (error) {
        if (
          !(error instanceof AppError) ||
          ![401, 403].includes(error.statusCode)
        ) {
          throw error;
        }
      }
    }

    clearAuthCookie(res);

    res.status(200).json({
      success: true,
      message: "Logout successful",
      data: null,
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// LOGOUT ALL DEVICES
// ==========================================

export const logoutAll = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError(
        "Authentication required.",
        401
      );
    }

    await authService.logoutAll(req.user.id);

    clearAuthCookie(res);

    res.status(200).json({
      success: true,
      message: "Logged out from all devices",
      data: null,
    });
  } catch (error) {
    next(error);
  }
};

export const forgotPassword = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await authService.forgotPassword(req.body);

    res.status(200).json({
      success: true,
      message:
        "If an account exists with this email, password reset instructions have been sent.",
      data: null,
    });
  } catch (error) {
    next(error);
  }
};

export const resetPassword = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await authService.resetPassword(req.body);

    res.status(200).json({
      success: true,
      message: "Password reset successful. Please sign in again.",
      data: null,
    });
  } catch (error) {
    next(error);
  }
};

export const changePassword = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError("Authentication required.", 401);
    }

    await authService.changePassword(
      req.user.id,
      req.body,
      req.user.sessionId
    );

    res.status(200).json({
      success: true,
      message: "Password updated successfully.",
      data: null,
    });
  } catch (error) {
    next(error);
  }
};

export const requestEmailVerification = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError("Authentication required.", 401);
    }

    await authService.requestEmailVerification(req.user.id);

    res.status(200).json({
      success: true,
      message: "Verification instructions have been sent.",
      data: null,
    });
  } catch (error) {
    next(error);
  }
};

export const verifyEmail = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await authService.verifyEmail(req.body);

    res.status(200).json({
      success: true,
      message: "Email verified successfully.",
      data: null,
    });
  } catch (error) {
    next(error);
  }
};

export const deactivateAccount = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError("Authentication required.", 401);
    }

    await authService.deactivateAccount(req.user.id, req.body);
    clearAuthCookie(res);

    res.status(200).json({
      success: true,
      message: "Account deactivated successfully.",
      data: null,
    });
  } catch (error) {
    next(error);
  }
};

export const getSocketToken = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError("Authentication required.", 401);
    }
    const token = authService.issueSocketToken(req.user);
    res.status(200).json({
      success: true,
      message: "Socket authentication token issued.",
      data: { token },
    });
  } catch (error) {
    next(error);
  }
};
