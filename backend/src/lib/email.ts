import { config } from "../config";
import { HttpError } from "./validate";

/**
 * Sends an email through Resend (https://resend.com). In development without a key,
 * the message is printed in the API's terminal instead, so you can still test resets.
 */
export async function sendEmail(to: string, subject: string, text: string) {
  if (!config.resendApiKey) {
    if (config.isDev) {
      console.log(`\n[email to ${to}] ${subject}\n${text}\n`);
      return;
    }
    throw new HttpError(503, "Email isn't set up yet. Please contact support.");
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${config.resendApiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: config.emailFrom, to: [to], subject, text }),
  });
  if (!res.ok) {
    throw new Error(`Email provider returned ${res.status}: ${await res.text().catch(() => "")}`);
  }
}
