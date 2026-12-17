export type UserRole =
  | "JOB_SEEKER"
  | "EMPLOYER"
  | "ADMIN";

export type RegistrationRole =
  | "JOB_SEEKER"
  | "EMPLOYER";

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  isVerified: boolean;
}

export interface LoginPayload {
  email: string;
  password: string;
  role: UserRole;
}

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

export interface AuthResponse {
  success: boolean;
  message: string;
  data: {
    user: AuthUser;
  };
}

export const dashboardRoutes: Record<UserRole, string> = {
  JOB_SEEKER: "/job-seeker",
  EMPLOYER: "/employer",
  ADMIN: "/admin",
};