import { reportError } from "./monitoring";
// Small input helpers so every route checks types and lengths the same way.

export class ValidationError extends Error {}

type TextOptions = { max: number; required?: boolean };

/** Returns a trimmed string, or undefined when optional and empty. Throws ValidationError otherwise. */
export function text(value: unknown, field: string, { max, required = true }: TextOptions): string | undefined {
  if (value === undefined || value === null || value === "") {
    if (required) throw new ValidationError(`${field} is required`);
    return undefined;
  }
  if (typeof value !== "string") throw new ValidationError(`${field} must be text`);
  const trimmed = value.trim();
  if (required && !trimmed) throw new ValidationError(`${field} is required`);
  if (trimmed.length > max) throw new ValidationError(`${field} must be ${max} characters or fewer`);
  return trimmed || undefined;
}

export function requiredText(value: unknown, field: string, max: number): string {
  return text(value, field, { max }) as string;
}

export const LIMITS = {
  name: 80,
  email: 254,
  passwordMin: 8,
  passwordMax: 128,
  title: 120,
  notes: 2000,
  summary: 2000,
  inviteCode: 12,
};

/** Shared catch-block handler: validation problems become 400s, anything else a logged 500. */
export function fail(res: { status: (code: number) => { json: (body: unknown) => unknown } }, error: unknown, label: string, message: string) {
  if (error instanceof ValidationError) {
    return res.status(400).json({ error: error.message });
  }
  if (error instanceof HttpError) {
    return res.status(error.status).json({ error: error.message, ...error.body });
  }
  reportError(error, label);
  return res.status(500).json({ error: message });
}

/** An error with an HTTP status, for permission and not-found cases. */
export class HttpError extends Error {
  constructor(public status: number, message: string, public body?: Record<string, unknown>) {
    super(message);
  }
}

/**
 * Normalises a phone number to international format. South African local numbers
 * ("082 123 4567") become +27821234567. Throws ValidationError if it doesn't look right.
 */
export function phoneNumber(value: unknown, field = "Phone number"): string {
  const raw = requiredText(value, field, 30).replace(/[\s\-()]/g, "");
  let phone = raw;
  if (/^0\d{9}$/.test(raw)) phone = "+27" + raw.slice(1);
  else if (/^27\d{9}$/.test(raw)) phone = "+" + raw;
  if (!/^\+\d{9,15}$/.test(phone)) throw new ValidationError(`${field} doesn't look right. Use a number like 082 123 4567`);
  return phone;
}
