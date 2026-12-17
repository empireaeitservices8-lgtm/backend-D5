
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "../generated/prisma/client";
import { env } from "./env";

// Parse the database connection URL
const databaseUrl = new URL(env.DATABASE_URL);

// Configure the TiDB Cloud database adapter
const adapter = new PrismaMariaDb({
  host: databaseUrl.hostname,

  port: Number(databaseUrl.port || 4000),

  user: decodeURIComponent(databaseUrl.username),

  password: decodeURIComponent(databaseUrl.password),

  database: decodeURIComponent(
    databaseUrl.pathname.slice(1)
  ),

  ssl: env.DB_SSL
    ? {
        minVersion: "TLSv1.2",
        rejectUnauthorized: true,
      }
    : undefined,

  connectionLimit: 10,
  connectTimeout: 15000,
  acquireTimeout: 25000,
  initializationTimeout: 20000,
  keepAliveDelay: 30000,
  idleTimeout: 60,
});

// Initialize Prisma Client
export const prisma = new PrismaClient({
  adapter,

  transactionOptions: {
    maxWait: 15000,
    timeout: 30000,
  },

  log:
    env.NODE_ENV === "development"
      ? ["warn", "error"]
      : ["error"],
});

// Connect to the database
export const connectDatabase = async (): Promise<void> => {
  try {
    await prisma.$connect();

    await prisma.$queryRaw`SELECT 1`;

    console.log("Prisma connected to TiDB Cloud successfully.");
  } catch (error) {
    console.error("Database connection failed:", error);
    throw error;
  }
};

// Check database health
export const pingDatabase = async (): Promise<boolean> => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
};

// Close the database connection
export const closeDatabase = async (): Promise<void> => {
  await prisma.$disconnect();

  console.log("Prisma database connection closed.");
};

export default prisma;
