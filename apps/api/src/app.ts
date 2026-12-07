import express, { type RequestHandler } from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { errorHandler } from "./middleware/error-handler.js";
import { academicRouter } from "./routes/academic.js";
import { healthRouter } from "./routes/health.js";
import { profileRouter } from "./routes/profile.js";
import { taskRouter } from "./routes/tasks.js";
import { documentRouter } from "./routes/documents.js";
import { academicAssistantRouter } from "./routes/academic-assistant.js";

export function createApp(
  options: { allowedOrigins?: readonly string[] } = {},
) {
  const app = express();
  const allowedOrigins = new Set(options.allowedOrigins ?? env.CORS_ORIGIN);

  const corsMiddleware: RequestHandler = (request, response, next) => {
    const origin = request.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      response.setHeader("Access-Control-Allow-Origin", origin);
      response.setHeader("Vary", "Origin");
      response.setHeader(
        "Access-Control-Allow-Methods",
        "GET, POST, PATCH, PUT, DELETE, OPTIONS",
      );
      response.setHeader(
        "Access-Control-Allow-Headers",
        "Authorization, Content-Type",
      );
      response.setHeader("Access-Control-Expose-Headers", "Retry-After");
      if (request.method === "OPTIONS") {
        response.status(204).end();
        return;
      }
    }
    next();
  };

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(corsMiddleware);
  app.use(express.json({ limit: "1mb" }));
  app.use("/api/health", healthRouter);
  app.use("/api/academic", academicRouter);
  app.use("/api/profile", profileRouter);
  app.use("/api/tasks", taskRouter);
  app.use("/api/documents", documentRouter);
  app.use("/api/academic-assistant", academicAssistantRouter);
  app.use((_request, response) => {
    response.status(404).json({ error: "Not found" });
  });
  app.use(errorHandler);

  return app;
}

export const app = createApp();
