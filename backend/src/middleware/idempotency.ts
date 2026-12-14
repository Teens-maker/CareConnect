import crypto from "crypto";
import type { NextFunction, Response } from "express";
import { prisma } from "../lib/prisma";
import { reportError } from "../lib/monitoring";
import type { AuthRequest } from "./auth";

/**
 * Makes changes safe to retry. When the app sends a change with an Idempotency-Key header
 * (it does for everything it queues while offline), the first answer is stored. Sending the
 * same change again returns that answer instead of doing it twice; reusing the key for a
 * different change is refused. Keys are per person and kept for a week.
 */
export async function idempotency(req: AuthRequest, res: Response, next: NextFunction) {
  const key = req.header("Idempotency-Key");
  if (!key || req.method === "GET" || !req.userId || Buffer.isBuffer(req.body)) return next();
  if (key.length > 100) return res.status(400).json({ error: "Idempotency-Key is too long" });

  const requestHash = crypto
    .createHash("sha256")
    .update(`${req.method} ${req.baseUrl}${req.path} ${JSON.stringify(req.body ?? {})}`)
    .digest("hex");
  try {
    const seen = await prisma.idempotencyKey.findUnique({ where: { userId_key: { userId: req.userId, key } } });
    if (seen) {
      if (seen.requestHash !== requestHash) {
        return res.status(422).json({ error: "This change key was already used for a different change" });
      }
      res.setHeader("Idempotent-Replay", "true");
      return res.status(seen.status).json(seen.response);
    }
  } catch (error) {
    return next(error);
  }

  // Store the answer as it goes out. Server errors aren't stored, so they can be retried.
  const send = res.json.bind(res);
  res.json = (body: unknown) => {
    if (res.statusCode < 500) {
      prisma.idempotencyKey
        .create({ data: { userId: req.userId!, key, requestHash, status: res.statusCode, response: (body ?? {}) as object } })
        .catch((error) => {
          // A duplicate here means two copies raced; the first one's answer is kept.
          if (!String(error).includes("Unique constraint")) reportError(error, "Store idempotency key");
        });
    }
    return send(body);
  };
  next();
}

export async function forgetOldKeys(now = new Date()) {
  const r = await prisma.idempotencyKey.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 7 * 24 * 3600 * 1000) } } });
  return r.count;
}
