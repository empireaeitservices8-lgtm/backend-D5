import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import cookieParser from "cookie-parser";

import { env } from "./config/env";
import { AppError } from "./utils/AppError";

import apiRoutes from "./routes";



import {
  apiLimiter,
} from "./middleware/rateLimit.middleware";

import {
  notFoundHandler,
} from "./middleware/notFound.middleware";

import {
  errorHandler,
} from "./middleware/error.middleware";

const app = express();

// Trust reverse proxy headers (Render / load balancers) for accurate rate limiting
app.set("trust proxy", 1);

// Disable Express identification

app.disable("x-powered-by");

// Security headers

app.use(helmet());

// Frontend communication

const primaryFrontendOrigin = new URL(
  env.FRONTEND_URL
).origin;

const allowedOrigins = new Set<string>([
  primaryFrontendOrigin,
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

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin)) {
        callback(null, true);
        return;
      }
      callback(new AppError("Not allowed by CORS.", 403));
    },

    credentials: true,

    methods: [
      "GET",
      "POST",
      "PUT",
      "PATCH",
      "DELETE",
      "OPTIONS",
    ],

    allowedHeaders: [
      "Content-Type",
      "Authorization",
    ],
  })
);

// Request logging

app.use(
  morgan(
    env.NODE_ENV === "production"
      ? "combined"
      : "dev"
  )
);

// Request body parsers

app.use(
  express.json({
    limit: "1mb",
  })
);

app.use(
  express.urlencoded({
    extended: true,
    limit: "1mb",
  })
);

// Cookie parser

app.use(cookieParser());

// Root endpoint

app.get("/", (_req, res) => {
  res.json({
    success: true,
    message: "Welcome to D5 Connect API",
    version: "1.0.0",
    healthEndpoint: "/api/v1/health",
  });
});

// API routes

app.use(
  "/api/v1",
  apiLimiter,
  apiRoutes
);

// Handle unknown routes

app.use(notFoundHandler);

// Global error handlingnpm run typecheck

app.use(errorHandler);

export default app;