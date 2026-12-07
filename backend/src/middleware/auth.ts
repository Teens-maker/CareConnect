import { Request, Response, NextFunction } from "express";
import { prisma } from "../lib/prisma";
import { verifyToken } from "../lib/tokens";

export interface AuthRequest extends Request {
  userId?: string;
}

/**
 * Checks the sign-in token, and that the account still exists and hasn't been
 * signed out everywhere since the token was issued.
 */
export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Please sign in again" });
  }
  let claims: { userId: string; v: number };
  try {
    claims = verifyToken(authHeader.slice(7));
  } catch {
    return res.status(401).json({ error: "Your session has expired. Please sign in again" });
  }
  try {
    const user = await prisma.user.findUnique({ where: { id: claims.userId }, select: { tokenVersion: true } });
    if (!user || user.tokenVersion !== claims.v) {
      return res.status(401).json({ error: "You've been signed out. Please sign in again" });
    }
    req.userId = claims.userId;
    next();
  } catch (err) {
    next(err);
  }
}
