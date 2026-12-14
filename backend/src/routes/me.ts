import { Router } from "express";
import bcrypt from "bcryptjs";
import { prisma } from "../lib/prisma";
import { requireAuth, AuthRequest } from "../middleware/auth";
import { notify } from "../lib/push";
import { signToken } from "../lib/tokens";
import { fail, HttpError, LIMITS, phoneNumber, requiredText, text, ValidationError } from "../lib/validate";
import { readPassword } from "./auth";
import { isValidZone, TIME_RE } from "../lib/time";
import { canSee } from "./documents";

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

const PREFS = { timezone: true, quietStart: true, quietEnd: true, notifyAsked: true, notifyReminders: true, notifyUpdates: true } as const;

// GET /api/me/preferences — notification choices and quiet hours
router.get("/preferences", async (req: AuthRequest, res) => {
  try {
    res.json(await prisma.user.findUniqueOrThrow({ where: { id: req.userId! }, select: PREFS }));
  } catch (error) {
    fail(res, error, "Preferences error", "Failed to load your settings");
  }
});

// PATCH /api/me/preferences
router.patch("/preferences", async (req: AuthRequest, res) => {
  try {
    const body = req.body ?? {};
    const data: Record<string, unknown> = {};
    for (const key of ["notifyAsked", "notifyReminders", "notifyUpdates"] as const) {
      if (key in body) {
        if (typeof body[key] !== "boolean") throw new ValidationError(`${key} must be true or false`);
        data[key] = body[key];
      }
    }
    if ("timezone" in body) {
      if (!isValidZone(String(body.timezone))) throw new ValidationError("Unknown time zone");
      data.timezone = String(body.timezone);
    }
    if ("quietStart" in body || "quietEnd" in body) {
      const start = body.quietStart ? String(body.quietStart) : null;
      const end = body.quietEnd ? String(body.quietEnd) : null;
      if ((start && !TIME_RE.test(start)) || (end && !TIME_RE.test(end)) || !!start !== !!end) {
        throw new ValidationError("Quiet hours need a start and end time like 22:00 and 07:00");
      }
      data.quietStart = start;
      data.quietEnd = end;
    }
    res.json(await prisma.user.update({ where: { id: req.userId! }, data, select: PREFS }));
  } catch (error) {
    fail(res, error, "Preferences error", "Failed to save your settings");
  }
});

// GET /api/me/export — a copy of everything this person can see, as JSON (POPIA access request)
router.get("/export", async (req: AuthRequest, res) => {
  try {
    const me = req.userId!;
    const account = await prisma.user.findUniqueOrThrow({ where: { id: me }, select: { ...PUBLIC_USER, ...PREFS } });
    const memberships = await prisma.circleMember.findMany({ where: { userId: me }, include: { circle: true } });
    const circles = [];
    for (const m of memberships) {
      const c = m.circle;
      const [members, tasks, updates, contacts, shopping, documents] = await Promise.all([
        prisma.circleMember.findMany({ where: { circleId: c.id }, select: { role: true, user: { select: { name: true } } } }),
        prisma.careShift.findMany({
          where: { circleId: c.id },
          orderBy: { scheduledAt: "asc" },
          select: {
            title: true, category: true, scheduledAt: true, status: true, ownership: true, notes: true, location: true, provider: true,
            source: true, result: true, outcome: true, cancelReason: true,
            assignee: { select: { name: true } },
            events: { orderBy: { createdAt: "asc" }, select: { type: true, message: true, createdAt: true, actor: { select: { name: true } } } },
          },
        }),
        prisma.handoffNote.findMany({ where: { circleId: c.id }, orderBy: { createdAt: "asc" }, select: { summary: true, mood: true, createdAt: true, author: { select: { name: true } } } }),
        prisma.emergencyContact.findMany({ where: { circleId: c.id }, select: { name: true, phone: true, relationship: true } }),
        prisma.shoppingItem.findMany({ where: { circleId: c.id }, select: { name: true, quantity: true, note: true, createdAt: true, boughtAt: true } }),
        prisma.document.findMany({ where: { circleId: c.id }, include: { versions: { select: { version: true, fileName: true, size: true, createdAt: true } } } }),
      ]);
      circles.push({
        name: c.name,
        yourRole: m.role,
        joinedAt: m.joinedAt,
        careRecipient: {
          name: c.careRecipientName,
          preferences: c.recipientPreferences,
          sharingBasis: c.sharingBasis,
          sharingAgreement: c.sharingAgreement,
          homeAddress: c.homeAddress,
          homeDirections: c.homeDirections,
        },
        members: members.map((x) => ({ name: x.user.name, role: x.role })),
        tasks,
        careUpdates: updates,
        emergencyContacts: contacts,
        shoppingList: shopping,
        // File contents are not included; open them in the app.
        documents: documents
          .filter((d) => canSee(d, me, m.role))
          .map((d) => ({ title: d.title, category: d.category, visibility: d.visibility, versions: d.versions })),
      });
    }
    res.setHeader("Content-Disposition", `attachment; filename="careconnect-export-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json({ exportedAt: new Date().toISOString(), account, circles });
  } catch (error) {
    fail(res, error, "Export error", "Failed to prepare your data");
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
