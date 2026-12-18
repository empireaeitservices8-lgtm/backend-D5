
import { randomUUID } from "node:crypto";

import { prisma } from "../config/database";

import {
  Prisma,
  type User,
} from "../generated/prisma/client";

import { userRepository } from "../repositories/user.repository";
import { sessionRepository } from "../repositories/session.repository";

import {
  hashPassword,
  comparePassword,
} from "../utils/password";

import {
  generateAccessToken,
  verifyAccessToken,
  generateSocketToken,
  verifySocketToken,
  getTokenExpiry,
  hashToken,
  generateResetToken,
} from "../utils/jwt";

import { env } from "../config/env";
import { AppError } from "../utils/AppError";

import type {
  AuthUser,
  AuthResult,
  AuthenticatedUser,
} from "../types/auth.types";

import {
  registerSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
  verifyEmailSchema,
  deactivateAccountSchema,
  type RegisterInput,
  type LoginInput,
} from "../validators/auth.validator";

// ==========================================
// FORMAT AUTHENTICATED USER
// ==========================================

const formatAuthUser = (
  user: Pick<
    User,
    "id" | "fullName" | "email" | "role" | "isVerified"
  >
): AuthUser => {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email ?? "",
    role: user.role,
    isVerified: user.isVerified,
  };
};

// ==========================================
// PREPARE AUTHENTICATION SESSION
// ==========================================

const prepareSession = (
  user: Pick<User, "id" | "role">
) => {
  const sessionId = randomUUID();

  const token = generateAccessToken({
    userId: user.id,
    role: user.role,
    sessionId,
  });

  const expiresAt = getTokenExpiry(token);

  return {
    token,
    expiresAt,

    sessionData: {
      id: sessionId,
      userId: user.id,
      tokenHash: hashToken(token),
      expiresAt,
    },
  };
};

// ==========================================
// AUTHENTICATION SERVICE
// ==========================================

export const authService = {
  // ========================================
  // REGISTER
  // ========================================

  async register(
    input: RegisterInput
  ): Promise<AuthResult> {
    const data = registerSchema.parse(input);

    const existingUser =
      await userRepository.findByEmail(data.email);

    if (existingUser) {
      throw new AppError(
        "An account with this email already exists.",
        409
      );
    }

    const passwordHash = await hashPassword(
      data.password
    );

    try {
      return await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            fullName: data.fullName,
            email: data.email,
            phone: data.phone || null,
            passwordHash,

            role: data.role,
            status: "ACTIVE",

            isVerified: false,
            emailVerified: false,

            termsAcceptedAt: new Date(),
            lastLoginAt: new Date(),

            ...(data.role === "JOB_SEEKER"
              ? {
                jobSeekerProfile: {
                  create: {
                    designation:
                      data.designation || null,
                  },
                },
              }
              : {
                employerProfile: {
                  create: {
                    organizationName:
                      data.organizationName!,
                    organizationType:
                      data.organizationType!,
                    designation:
                      data.designation || null,
                  },
                },
              }),
          },
        });

        const session = prepareSession(user);

        await tx.session.create({
          data: session.sessionData,
        });

        return {
          user: formatAuthUser(user),
          token: session.token,
          expiresAt: session.expiresAt,
        };
      });
    } catch (error) {
      if (
        error instanceof
        Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new AppError(
          "An account with this email already exists.",
          409
        );
      }

      throw error;
    }
  },

  // ========================================
  // LOGIN
  // ========================================

  async login(
    input: LoginInput
  ): Promise<AuthResult> {
    const data = loginSchema.parse(input);

    const user = await userRepository.findByEmail(
      data.email
    );

    if (!user || !user.passwordHash) {
      throw new AppError(
        "Invalid email or password.",
        401
      );
    }

    const isPasswordValid = await comparePassword(
      data.password,
      user.passwordHash
    );

    if (!isPasswordValid) {
      throw new AppError(
        "Invalid email or password.",
        401
      );
    }

    if (user.role !== data.role) {
      throw new AppError(
        "Invalid credentials for the selected portal.",
        401
      );
    }

    if (user.status !== "ACTIVE") {
      throw new AppError(
        "Your account is not active. Please contact support.",
        403
      );
    }

    const session = prepareSession(user);

    await prisma.$transaction(async (tx) => {
      await tx.session.create({
        data: session.sessionData,
      });

      await tx.user.update({
        where: {
          id: user.id,
        },

        data: {
          lastLoginAt: new Date(),
        },
      });
    });

    return {
      user: formatAuthUser(user),
      token: session.token,
      expiresAt: session.expiresAt,
    };
  },

  // ========================================
  // VALIDATE AUTHENTICATION SESSION
  // ========================================

  async validateSession(
    token: string
  ): Promise<AuthenticatedUser> {
    let payload;

    try {
      payload = verifyAccessToken(token);
    } catch {
      throw new AppError(
        "Invalid or expired authentication token.",
        401
      );
    }

    const session =
      await sessionRepository.findById(
        payload.sessionId
      );

    if (
      !session ||
      session.userId !== payload.userId ||
      session.tokenHash !== hashToken(token) ||
      session.revokedAt ||
      session.expiresAt <= new Date()
    ) {
      throw new AppError(
        "Your session has expired. Please log in again.",
        401
      );
    }

    if (session.user.status !== "ACTIVE") {
      throw new AppError(
        "Your account is not active.",
        403
      );
    }

    if (session.user.role !== payload.role) {
      throw new AppError(
        "Your account permissions have changed. Please log in again.",
        401
      );
    }

    return {
      id: session.user.id,
      role: session.user.role,
      sessionId: session.id,
    };
  },

  async validateSocketToken(token: string): Promise<AuthenticatedUser> {
    let payload;
    try {
      payload = verifySocketToken(token);
    } catch {
      throw new AppError("Invalid or expired socket token.", 401);
    }

    const session = await sessionRepository.findById(payload.sessionId);
    if (
      !session ||
      session.userId !== payload.userId ||
      session.revokedAt ||
      session.expiresAt <= new Date()
    ) {
      throw new AppError("Your session has expired. Please log in again.", 401);
    }

    if (session.user.status !== "ACTIVE") {
      throw new AppError("Your account is not active.", 403);
    }

    if (session.user.role !== payload.role) {
      throw new AppError(
        "Your account permissions have changed. Please log in again.",
        401
      );
    }

    return {
      id: session.user.id,
      role: session.user.role,
      sessionId: session.id,
    };
  },

  issueSocketToken(user: AuthenticatedUser): string {
    return generateSocketToken({
      userId: user.id,
      role: user.role,
      sessionId: user.sessionId,
    });
  },

  // ========================================
  // GET CURRENT USER
  // ========================================

  async getCurrentUser(
    userId: string
  ): Promise<AuthUser> {
    const user =
      await userRepository.findPublicUserById(
        userId
      );

    if (!user) {
      throw new AppError(
        "User account not found.",
        404
      );
    }

    if (user.status !== "ACTIVE") {
      throw new AppError(
        "Your account is not active.",
        403
      );
    }

    return formatAuthUser(user);
  },

  // ========================================
  // LOGOUT
  // ========================================

  async logout(
    sessionId: string,
    userId: string
  ): Promise<void> {
    await sessionRepository.revoke(
      sessionId,
      userId
    );
  },

  // ========================================
  // LOGOUT FROM ALL DEVICES
  // ========================================

  async logoutAll(
    userId: string
  ): Promise<void> {
    await sessionRepository.revokeAllUserSessions(
      userId
    );
  },

  async forgotPassword(input: unknown): Promise<void> {
    const smtpConfigured = Boolean(
      process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS
    );
    if (env.NODE_ENV === "production" && !smtpConfigured) {
      throw new AppError(
        "Password reset email delivery is unavailable until SMTP configuration is completed. Please contact support.",
        503
      );
    }

    const { email } = forgotPasswordSchema.parse(input);
    const user = await userRepository.findByEmail(email);

    if (!user || user.status !== "ACTIVE") {
      return;
    }

    const rawToken = generateResetToken();
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    await prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: new Date() },
      });

      await tx.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
        },
      });
    });

    if (env.NODE_ENV === "development") {
      console.log(
        `[DEV PASSWORD RESET] ${env.FRONTEND_URL}/reset-password?token=${rawToken}`
      );
    }
  },

  async resetPassword(input: unknown): Promise<void> {
    const { token, password } = resetPasswordSchema.parse(input);
    const tokenHash = hashToken(token);
    const now = new Date();

    const record = await prisma.passwordResetToken.findUnique({
      where: { tokenHash },
    });

    if (
      !record ||
      record.usedAt ||
      record.expiresAt <= now
    ) {
      throw new AppError(
        "Password reset link is invalid or has expired.",
        400
      );
    }

    const passwordHash = await hashPassword(password);

    await prisma.$transaction(async (tx) => {
      const claimed = await tx.passwordResetToken.updateMany({
        where: {
          id: record.id,
          usedAt: null,
          expiresAt: { gt: now },
        },
        data: { usedAt: new Date() },
      });

      if (claimed.count === 0) {
        throw new AppError(
          "Password reset link is invalid or has expired.",
          400
        );
      }

      await tx.user.update({
        where: { id: record.userId },
        data: { passwordHash },
      });

      await tx.session.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });
  },

  async changePassword(
    userId: string,
    input: unknown,
    currentSessionId?: string
  ): Promise<void> {
    const { currentPassword, newPassword } =
      changePasswordSchema.parse(input);

    if (currentPassword === newPassword) {
      throw new AppError(
        "New password must be different from your current password.",
        400
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, passwordHash: true, status: true },
    });

    if (!user || user.status !== "ACTIVE") {
      throw new AppError("Account not found or inactive.", 404);
    }

    if (!user.passwordHash) {
      throw new AppError(
        "Password login is not configured for this account.",
        400
      );
    }

    const isMatch = await comparePassword(
      currentPassword,
      user.passwordHash
    );

    if (!isMatch) {
      throw new AppError("Current password is incorrect.", 400);
    }

    const passwordHash = await hashPassword(newPassword);

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash },
      });

      await tx.session.updateMany({
        where: {
          userId: user.id,
          revokedAt: null,
          ...(currentSessionId
            ? { id: { not: currentSessionId } }
            : {}),
        },
        data: { revokedAt: new Date() },
      });
    });
  },

  async requestEmailVerification(userId: string): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, emailVerified: true, status: true },
    });

    if (!user || user.status !== "ACTIVE") {
      throw new AppError("Account not found.", 404);
    }

    if (user.emailVerified) {
      return;
    }

    const rawToken = generateResetToken();
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await prisma.$transaction(async (tx) => {
      await tx.emailVerificationToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: new Date() },
      });

      await tx.emailVerificationToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
        },
      });
    });

    if (env.NODE_ENV === "development") {
      console.log(
        `[DEV EMAIL VERIFY] ${env.FRONTEND_URL}/verify-email?token=${rawToken}`
      );
    }
  },

  async verifyEmail(input: unknown): Promise<void> {
    const { token } = verifyEmailSchema.parse(input);
    const tokenHash = hashToken(token);
    const now = new Date();

    const record = await prisma.emailVerificationToken.findUnique({
      where: { tokenHash },
    });

    if (
      !record ||
      record.usedAt ||
      record.expiresAt <= now
    ) {
      throw new AppError(
        "Email verification link is invalid or expired.",
        400
      );
    }

    await prisma.$transaction(async (tx) => {
      const claimed = await tx.emailVerificationToken.updateMany({
        where: {
          id: record.id,
          usedAt: null,
          expiresAt: { gt: now },
        },
        data: { usedAt: new Date() },
      });

      if (claimed.count === 0) {
        throw new AppError(
          "Email verification link is invalid or expired.",
          400
        );
      }

      await tx.user.update({
        where: { id: record.userId },
        data: { emailVerified: true },
      });
    });
  },

  async deactivateAccount(userId: string, input: unknown): Promise<void> {
    const { password } = deactivateAccountSchema.parse(input);

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, passwordHash: true, status: true },
    });

    if (!user || user.status !== "ACTIVE") {
      throw new AppError("Account not found or already inactive.", 404);
    }

    if (!user.passwordHash) {
      throw new AppError(
        "Password login is not configured for this account.",
        400
      );
    }

    const isMatch = await comparePassword(password, user.passwordHash);
    if (!isMatch) {
      throw new AppError("Incorrect password.", 400);
    }

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { status: "INACTIVE" },
      });

      await tx.session.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });
  },
};
