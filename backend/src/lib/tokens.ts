import jwt from "jsonwebtoken";
import { config } from "../config";

/** A sign-in token. `v` is the user's tokenVersion: bumping it signs out every device. */
export function signToken(userId: string, tokenVersion: number) {
  return jwt.sign({ userId, v: tokenVersion }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
}

export function verifyToken(token: string): { userId: string; v: number } {
  const payload = jwt.verify(token, config.jwtSecret) as { userId: string; v?: number };
  return { userId: payload.userId, v: payload.v ?? 0 };
}
