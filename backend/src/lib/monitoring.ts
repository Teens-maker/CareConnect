import * as Sentry from "@sentry/node";
import { config } from "../config";

/**
 * Error reporting. Only runs when SENTRY_DSN is set. Request bodies, headers and
 * user details are never sent, so care information stays out of error reports.
 */
export function initMonitoring() {
  if (!config.sentryDsn) return;
  Sentry.init({
    dsn: config.sentryDsn,
    environment: config.env,
    tracesSampleRate: 0,
    beforeSend(event) {
      if (event.request) {
        delete event.request.data;
        delete event.request.headers;
        delete event.request.cookies;
        delete event.request.query_string;
      }
      delete event.user;
      return event;
    },
  });
}

export function reportError(error: unknown, where: string) {
  console.error(`${where}:`, error);
  if (config.sentryDsn) Sentry.captureException(error, { tags: { where } });
}
