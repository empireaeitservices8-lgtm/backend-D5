
import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),

  PORT: z.coerce
    .number()
    .int()
    .min(1)
    .max(65535)
    .default(4000),

  FRONTEND_URL: z
    .string()
    .url()
    .default("http://localhost:3002"),

  DATABASE_URL: z.string().min(1),

  DB_SSL: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),

  JWT_SECRET: z.string().min(32),

  JWT_EXPIRES_IN: z.string().default("1d"),

  COOKIE_NAME: z.string().default("d5_connect_session"),

  COOKIE_SAME_SITE: z
    .enum(["lax", "none", "strict"])
    .optional(),
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error(
    "Invalid environment configuration:",
    parsedEnv.error.flatten().fieldErrors
  );

  process.exit(1);
}

export const env = parsedEnv.data;
