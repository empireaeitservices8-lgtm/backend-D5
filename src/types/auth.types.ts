
import type { UserRole } from "../generated/prisma/client";

export type RegistrationRole = "JOB_SEEKER" | "EMPLOYER";

export interface RegisterPayload {
  fullName: string;
  email: string;
  phone?: string;
  password: string;
  role: RegistrationRole;

  organizationName?: string;
  organizationType?: string;
  designation?: string;

  planId?: string;
  billingCycle?: "monthly" | "yearly";

  acceptTerms: boolean;
}

export interface LoginPayload {
  email: string;
  password: string;
  role: UserRole;
}

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  isVerified: boolean;
}

export interface JwtPayload {
  userId: string;
  role: UserRole;
  sessionId: string;
}

export interface AuthResult {
  user: AuthUser;
  token: string;
  expiresAt: Date;
}

export interface ForgotPasswordPayload {
  email: string;
}

export interface ResetPasswordPayload {
  token: string;
  password: string;
}

export interface AuthenticatedUser {
  id: string;
  role: UserRole;
  sessionId: string;
}
