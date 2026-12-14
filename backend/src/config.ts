import dotenv from "dotenv";

// Load .env before anything reads process.env. Every other module imports
// settings from here instead of reading process.env directly.
dotenv.config();

const env = process.env.NODE_ENV || "development";
const isDev = env === "development" || env === "test";
const jwtSecret = process.env.JWT_SECRET;

if (!isDev && (!jwtSecret || jwtSecret.length < 32)) {
  throw new Error("JWT_SECRET must be set to at least 32 random characters outside development");
}
if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL must be set (a PostgreSQL connection string)");
}

const list = (v?: string) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []);

export const config = {
  env,
  isDev,
  port: Number(process.env.PORT || 8000),
  // The fallback only ever applies in development and tests.
  jwtSecret: jwtSecret || "careconnect-dev-only-secret-do-not-use-in-production",
  jwtExpiresIn: "30d" as const,
  // Hosts like Render put a proxy in front of the API. Without this, rate limits
  // would treat every user as the proxy's one address and lock everyone out together.
  trustProxy: Number(process.env.TRUST_PROXY ?? (isDev ? 0 : 1)),
  // Browser origins allowed to call the API (the phone app doesn't need CORS).
  corsOrigins: list(process.env.CORS_ORIGINS),
  // Email for password reset codes (https://resend.com). Unset in development: codes are logged.
  resendApiKey: process.env.RESEND_API_KEY,
  emailFrom: process.env.EMAIL_FROM || "CareConnect <no-reply@example.com>",
  // Error reporting (https://sentry.io). Optional.
  sentryDsn: process.env.SENTRY_DSN,
  // Encrypts stored documents. Kept apart from JWT_SECRET; required for uploads in production.
  documentsKey: process.env.DOCUMENTS_KEY || (isDev ? "development-only-documents-key" : ""),
  // Push notifications through Expo. Set to "false" to switch sending off.
  pushEnabled: process.env.PUSH_ENABLED !== "false" && env !== "test",
};
