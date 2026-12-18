
import jwt, { type SignOptions } from "jsonwebtoken";
import { createHash, randomBytes } from "node:crypto";

import { env } from "../config/env";
import type { JwtPayload } from "../types/auth.types";

const JWT_ISSUER = "d5-connect";
const JWT_AUDIENCE = "d5-connect-users";

export const generateAccessToken = (
  payload: JwtPayload
): string => {
  const options: SignOptions = {
    expiresIn: env.JWT_EXPIRES_IN as SignOptions["expiresIn"],
    algorithm: "HS256",
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  };

  return jwt.sign(payload, env.JWT_SECRET, options);
};

export const verifyAccessToken = (
  token: string
): JwtPayload => {
  const decoded = jwt.verify(token, env.JWT_SECRET, {
    algorithms: ["HS256"],
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });

  if (
    typeof decoded === "string" ||
    typeof decoded.userId !== "string" ||
    typeof decoded.sessionId !== "string" ||
    !["JOB_SEEKER", "EMPLOYER", "ADMIN"].includes(
      decoded.role
    )
  ) {
    throw new Error("Invalid authentication token.");
  }

  return {
    userId: decoded.userId,
    role: decoded.role,
    sessionId: decoded.sessionId,
  };
};

export const getTokenExpiry = (token: string): Date => {
  const decoded = jwt.decode(token);

  if (
    !decoded ||
    typeof decoded === "string" ||
    typeof decoded.exp !== "number"
  ) {
    throw new Error("Invalid token expiration.");
  }

  return new Date(decoded.exp * 1000);
};

export const hashToken = (token: string): string => {
  return createHash("sha256")
    .update(token)
    .digest("hex");
};

export const generateResetToken = (): string => {
  return randomBytes(32).toString("hex");
};

export const generateSocketToken = (payload: JwtPayload): string => {
  return jwt.sign({ ...payload, purpose: "socket" }, env.JWT_SECRET, {
    expiresIn: "2m",
    algorithm: "HS256",
    issuer: JWT_ISSUER,
    audience: "d5-connect-socket",
  });
};

export const verifySocketToken = (token: string): JwtPayload => {
  const decoded = jwt.verify(token, env.JWT_SECRET, {
    algorithms: ["HS256"],
    issuer: JWT_ISSUER,
    audience: "d5-connect-socket",
  });

  if (
    typeof decoded === "string" ||
    decoded.purpose !== "socket" ||
    typeof decoded.userId !== "string" ||
    typeof decoded.sessionId !== "string" ||
    !["JOB_SEEKER", "EMPLOYER", "ADMIN"].includes(decoded.role)
  ) {
    throw new Error("Invalid socket authentication token.");
  }

  return {
    userId: decoded.userId,
    role: decoded.role,
    sessionId: decoded.sessionId,
  };
};
