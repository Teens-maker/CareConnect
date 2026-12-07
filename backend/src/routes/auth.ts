import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { prisma } from "../lib/prisma";
import { config } from "../config";
import { sendEmail } from "../lib/email";
import { signToken } from "../lib/tokens";
import { fail, HttpError, LIMITS, phoneNumber, requiredText, ValidationError } from "../lib/validate";

const router = Router();

const RESET_MINUTES = 15;
const RESET_MAX_ATTEMPTS = 5;
const PUBLIC_USER = { id: true, name: true, email: true, phone: true, createdAt: true } as const;

export function readEmail(value: unknown): string {
  const email = requiredText(value, "Email", LIMITS.email).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ValidationError("Enter a valid email address");
  return email;
}

export function readPassword(value: unknown, isNew: boolean): string {
  if (typeof value !== "string" || !value) throw new ValidationError("Password is required");
  if (value.length > LIMITS.passwordMax) throw new ValidationError("Password is too long");
  if (isNew && value.length < LIMITS.passwordMin) {
    throw new ValidationError(`Password must be at least ${LIMITS.passwordMin} characters`);
  }
  return value;
}

/** Reset codes are stored only as a keyed hash, so a database leak doesn't reveal them. */
function hashCode(code: string, userId: string) {
  return crypto.createHmac("sha256", config.jwtSecret).update(`${userId}:${code}`).digest("hex");
}

// POST /api/auth/register
router.post("/register", async (req, res) => {
  try {
    const name = requiredText(req.body?.name, "Name", LIMITS.name);
    const email = readEmail(req.body?.email);
    const password = readPassword(req.body?.password, true);
    const phone = req.body?.phone ? phoneNumber(req.body.phone) : null;

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) throw new HttpError(409, "An account with this email already exists");

    const user = await prisma.user.create({
      data: { name, email, phone, passwordHash: await bcrypt.hash(password, 10) },
      select: { ...PUBLIC_USER, tokenVersion: true },
    });
    const { tokenVersion, ...publicUser } = user;
    res.status(201).json({ token: signToken(user.id, tokenVersion), user: publicUser });
  } catch (error) {
    fail(res, error, "Register error", "Failed to register user");
  }
});

// POST /api/auth/login
router.post("/login", async (req, res) => {
  try {
    const email = readEmail(req.body?.email);
    const password = readPassword(req.body?.password, false);
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new HttpError(401, "Invalid email or password");
    }
    res.json({
      token: signToken(user.id, user.tokenVersion),
      user: { id: user.id, name: user.name, email: user.email, phone: user.phone, createdAt: user.createdAt },
    });
  } catch (error) {
    fail(res, error, "Login error", "Failed to log in");
  }
});

// POST /api/auth/forgot-password — emails a 6-digit code.
// Always answers the same way, so it can't be used to find out who has an account.
router.post("/forgot-password", async (req, res) => {
  try {
    const email = readEmail(req.body?.email);
    const user = await prisma.user.findUnique({ where: { email } });
    if (user) {
      const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
      await prisma.$transaction([
        // Only the newest code works.
        prisma.passwordReset.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } }),
        prisma.passwordReset.create({
          data: {
            userId: user.id,
            codeHash: hashCode(code, user.id),
            expiresAt: new Date(Date.now() + RESET_MINUTES * 60 * 1000),
          },
        }),
      ]);
      await sendEmail(
        user.email,
        "Your CareConnect reset code",
        `Hi ${user.name.split(" ")[0]},\n\nYour code to reset your CareConnect password is ${code}.\n` +
          `It works once and expires in ${RESET_MINUTES} minutes.\n\nIf you didn't ask for this, you can ignore this email.`
      );
    }
    res.json({ message: "If that email has an account, we've sent a code to it." });
  } catch (error) {
    fail(res, error, "Forgot password error", "Couldn't send the code. Please try again.");
  }
});

// POST /api/auth/reset-password — checks the code, sets the new password, signs out other devices
router.post("/reset-password", async (req, res) => {
  try {
    const email = readEmail(req.body?.email);
    const code = requiredText(req.body?.code, "Code", 12).replace(/\s/g, "");
    const password = readPassword(req.body?.password, true);
    const wrong = new HttpError(400, "That code isn't right or has expired. Ask for a new one.");

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) throw wrong;
    const reset = await prisma.passwordReset.findFirst({
      where: { userId: user.id, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    });
    if (!reset || reset.attempts >= RESET_MAX_ATTEMPTS) throw wrong;

    const expected = Buffer.from(reset.codeHash, "hex");
    const given = Buffer.from(hashCode(code, user.id), "hex");
    if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) {
      await prisma.passwordReset.update({ where: { id: reset.id }, data: { attempts: { increment: 1 } } });
      throw wrong;
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.passwordReset.update({ where: { id: reset.id }, data: { usedAt: new Date() } });
      return tx.user.update({
        where: { id: user.id },
        data: { passwordHash: await bcrypt.hash(password, 10), tokenVersion: { increment: 1 } },
        select: { ...PUBLIC_USER, tokenVersion: true },
      });
    });
    const { tokenVersion, ...publicUser } = updated;
    res.json({ token: signToken(updated.id, tokenVersion), user: publicUser });
  } catch (error) {
    fail(res, error, "Reset password error", "Couldn't reset the password");
  }
});

export default router;
