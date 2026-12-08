import { config } from "./config";
import { initMonitoring, reportError } from "./lib/monitoring";
import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import authRoutes from "./routes/auth";
import circleRoutes from "./routes/circles";
import meRoutes from "./routes/me";
import pages from "./pages";
import { HttpError, ValidationError } from "./lib/validate";

initMonitoring();

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy);
  // The phone app doesn't use CORS. Browsers are only allowed from CORS_ORIGINS
  // (in development, any origin, for the web preview).
  app.use(cors(config.isDev ? {} : { origin: config.corsOrigins }));
  app.use(express.json({ limit: "100kb" }));

  // Slow down password guessing, reset-code guessing and invite-code guessing.
  const limiter = (limit: number, error: string) =>
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: { error },
      // The automated tests sign up many accounts from one address.
      skip: () => config.env === "test",
    });
  const authLimiter = limiter(20, "Too many attempts. Please wait a few minutes and try again.");
  const joinLimiter = limiter(10, "Too many invite code attempts. Please wait a few minutes and try again.");

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "careconnect-api" });
  });

  app.use("/api/auth", authLimiter, authRoutes);
  app.use("/api/circles/join", joinLimiter);
  app.use("/api/circles", circleRoutes);
  app.use("/api/me", meRoutes);
  // Public pages: privacy policy, account deletion and tappable invite links
  app.use(pages);

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  // Turns bad JSON and validation problems into clear 400s, and never leaks stack traces.
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...err.body });
    if (err?.type === "entity.parse.failed") return res.status(400).json({ error: "Request body is not valid JSON" });
    if (err?.type === "entity.too.large") return res.status(413).json({ error: "Request is too large" });
    reportError(err, "Unhandled error");
    res.status(500).json({ error: "Something went wrong" });
  });

  return app;
}
