import { Router } from "express";
import bcrypt from "bcryptjs";
import { prisma } from "../lib/prisma";
import { requireAuth, AuthRequest } from "../middleware/auth";
import { notify } from "../lib/push";
import { signToken } from "../lib/tokens";
import { fail, HttpError, LIMITS, phoneNumber, requiredText, text, ValidationError } from "../lib/validate";
import { readPassword } from "./auth";

const router = Router();
router.use(requireAuth);

const PUBLIC_USER = { id: true, name: true, email: true, phone: true, createdAt: true } as const;

async function checkPassword(userId: string, password: unknown) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await bcrypt.compare(readPassword(password, false), user.passwordHash))) {
    throw new HttpError(403, "That password isn't right");
  }
  return user;
}

// GET /api/me
router.get("/", async (req: AuthRequest, res) => {
  try {
    res.json(await prisma.user.findUniqueOrThrow({ where: { id: req.userId! }, select: PUBLIC_USER }));
  } catch (error) {
    fail(res, error, "Me error", "Failed to load your account");
  }
});

// PATCH /api/me — update your name or cellphone number (used for WhatsApp reminders)
router.patch("/", async (req: AuthRequest, res) => {
  try {
    const body = req.body ?? {};
    const data: { name?: string; phone?: string | null } = {};
    if ("name" in body) data.name = requiredText(body.name, "Name", LIMITS.name);
    if ("phone" in body) data.phone = body.phone ? phoneNumber(body.phone) : null;
    res.json(await prisma.user.update({ where: { id: req.userId! }, data, select: PUBLIC_USER }));
  } catch (error) {
    fail(res, error, "Update me error", "Failed to save your details");
  }
});

// POST /api/me/password — change password; other devices are signed out, this one gets a new token
router.post("/password", async (req: AuthRequest, res) => {
  try {
    await checkPassword(req.userId!, req.body?.currentPassword);
    const password = readPassword(req.body?.newPassword, true);
    const user = await prisma.user.update({
      where: { id: req.userId! },
      data: { passwordHash: await bcrypt.hash(password, 10), tokenVersion: { increment: 1 } },
    });
    res.json({ token: signToken(user.id, user.tokenVersion) });
  } catch (error) {
    fail(res, error, "Change password error", "Couldn't change your password");
  }
});

// POST /api/me/sign-out-everywhere — every phone, including this one, must sign in again
router.post("/sign-out-everywhere", async (req: AuthRequest, res) => {
  try {
    await prisma.$transaction([
      prisma.user.update({ where: { id: req.userId! }, data: { tokenVersion: { increment: 1 } } }),
      prisma.pushToken.deleteMany({ where: { userId: req.userId! } }),
    ]);
    res.json({ signedOut: true });
  } catch (error) {
    fail(res, error, "Sign out everywhere error", "Couldn't sign out your devices");
  }
});

// POST /api/me/push-tokens — this phone wants push notifications
router.post("/push-tokens", async (req: AuthRequest, res) => {
  try {
    const token = requiredText(req.body?.token, "Push token", 200);
    if (!/^(Exponent|Expo)PushToken\[[^\]]+\]$/.test(token)) throw new ValidationError("That isn't an Expo push token");
    const platform = text(req.body?.platform, "Platform", { max: 20, required: false }) ?? null;
    // A phone that changes hands moves its token to the new account.
    await prisma.pushToken.upsert({
      where: { token },
      create: { token, platform, userId: req.userId! },
      update: { userId: req.userId!, platform },
    });
    res.status(201).json({ saved: true });
  } catch (error) {
    fail(res, error, "Save push token error", "Couldn't turn on notifications");
  }
});

// DELETE /api/me/push-tokens — this phone signed out or turned notifications off
router.delete("/push-tokens", async (req: AuthRequest, res) => {
  try {
    const token = requiredText(req.body?.token, "Push token", 200);
    await prisma.pushToken.deleteMany({ where: { token, userId: req.userId! } });
    res.json({ deleted: true });
  } catch (error) {
    fail(res, error, "Delete push token error", "Couldn't turn off notifications");
  }
});

/**
 * DELETE /api/me — delete your account and your data (required by Apple and Google).
 * Circles you coordinate alone get a new coordinator; circles where you're the only
 * member are deleted. Your open tasks go back to "nobody has this yet".
 */
router.delete("/", async (req: AuthRequest, res) => {
  try {
    const me = req.userId!;
    await checkPassword(me, req.body?.password);

    const promoted: string[] = [];
    await prisma.$transaction(async (tx) => {
      const memberships = await tx.circleMember.findMany({
        where: { userId: me },
        include: { circle: { include: { members: { orderBy: { joinedAt: "asc" } } } } },
      });
      for (const m of memberships) {
        const others = m.circle.members.filter((x) => x.userId !== me);
        if (others.length === 0) {
          await tx.careCircle.delete({ where: { id: m.circleId } });
          continue;
        }
        if (m.role === "COORDINATOR" && !others.some((x) => x.role === "COORDINATOR")) {
          const next = others.find((x) => x.role === "MEMBER") ?? others[0];
          await tx.circleMember.update({ where: { id: next.id }, data: { role: "COORDINATOR" } });
          promoted.push(next.userId);
        }
      }
      await tx.careShift.updateMany({
        where: { assigneeId: me, status: "SCHEDULED" },
        data: { assigneeId: null, ownership: "UNASSIGNED", askedAt: null, revision: { increment: 1 } },
      });
      await tx.user.delete({ where: { id: me } });
    });

    notify(promoted, {
      title: "You're now a coordinator",
      body: "Someone left a care circle you belong to. Open CareConnect to see what needs doing.",
      data: { screen: "circle" },
    });
    res.json({ deleted: true });
  } catch (error) {
    fail(res, error, "Delete account error", "Couldn't delete your account");
  }
});

export default router;
