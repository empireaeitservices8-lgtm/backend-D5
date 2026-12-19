import http, { type Server } from "node:http";
import app from "./app";
import { env } from "./config/env";
import {
  connectDatabase,
  closeDatabase,
} from "./config/database";
import { initSocketServer } from "./realtime/socket";
import { schedulerService } from "./services/scheduler.service";

let server: Server | null = null;

function shutdown(signal: string) {
  console.log(`\n${signal} received. Closing server...`);
  schedulerService.stopInProcessScheduler();

  const timeout = setTimeout(() => {
    console.error("Forced server shutdown.");
    process.exit(1);
  }, 10000);

  timeout.unref();

  const finishShutdown = async () => {
    try {
      await closeDatabase();
      clearTimeout(timeout);
      console.log("Server closed successfully.");
      process.exit(0);
    } catch (error) {
      clearTimeout(timeout);
      console.error("Shutdown failed:", error);
      process.exit(1);
    }
  };

  if (!server) {
    void finishShutdown();
    return;
  }

  server.close((error) => {
    if (error) {
      clearTimeout(timeout);
      console.error("Shutdown failed:", error);
      process.exit(1);
    }

    void finishShutdown();
  });
}

async function startServer() {
  try {
    await connectDatabase();
  } catch (error) {
    console.error("Database connection failed:", error);
    process.exit(1);
  }

  const httpServer = http.createServer(app);
  initSocketServer(httpServer);

  server = httpServer.listen(env.PORT, () => {
    schedulerService.startInProcessScheduler();
    console.log("");
    console.log("====================================");
    console.log("      D5 CONNECT BACKEND");
    console.log("====================================");

    console.log(`Environment: ${env.NODE_ENV}`);

    console.log(
      `Server: http://localhost:${env.PORT}`
    );

    console.log(
      `API: http://localhost:${env.PORT}/api/v1`
    );

    console.log(
      `Health: http://localhost:${env.PORT}/api/v1/health`
    );

    console.log(
      `Frontend: ${env.FRONTEND_URL}`
    );

    console.log("====================================");
  });

  server.on("error", (error) => {
    console.error("Server startup failed:", error);
    process.exit(1);
  });
}

process.once("SIGINT", () => shutdown("SIGINT"));

process.once("SIGTERM", () => shutdown("SIGTERM"));

void startServer();