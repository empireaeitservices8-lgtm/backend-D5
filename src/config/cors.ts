import { env } from "./env";

const primaryFrontendOrigin = new URL(env.FRONTEND_URL).origin;

const extraOrigins = (process.env.CORS_ORIGINS || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

export const allowedCorsOrigins = new Set<string>([
  primaryFrontendOrigin,
  ...extraOrigins,
  ...(env.NODE_ENV === "development"
    ? [
        "http://localhost:3000",
        "http://localhost:3001",
        "http://localhost:3002",
        "http://localhost:3003",
        "http://127.0.0.1:3000",
        "http://127.0.0.1:3001",
        "http://127.0.0.1:3002",
      ]
    : []),
]);

export function isAllowedCorsOrigin(origin?: string | null): boolean {
  if (!origin) return true;
  return allowedCorsOrigins.has(origin);
}

