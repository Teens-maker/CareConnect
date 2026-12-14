import { Router } from "express";
import { extendDueSeries } from "../lib/series";
import { reportError } from "../lib/monitoring";
import crypto from "crypto";
import { prisma } from "../lib/prisma";
import { requireAuth, AuthRequest } from "../middleware/auth";
import { requireMember } from "../lib/membership";
import { fail, HttpError, LIMITS, phoneNumber, requiredText, text, ValidationError } from "../lib/validate";
import taskRoutes, { SHIFT_INCLUDE } from "./tasks";
import shoppingRoutes from "./shopping";
import { notify } from "../lib/push";

const router = Router();
router.use(requireAuth);

const VALID_MOODS = ["GOOD", "FAIR", "NEEDS_ATTENTION"] as const;
const INVITE_TTL_HOURS = 48;

// 8 characters, no look-alikes (0/O, 1/I/L): about a trillion combinations.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function generateCode(): string {
  let code = "";
  for (let i = 0; i < 8; i++) code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return code;
}

async function uniqueCode(): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateCode();
    const [circle, invite] = await Promise.all([
      prisma.careCircle.findUnique({ where: { inviteCode: code } }),
      prisma.circleInvite.findUnique({ where: { code } }),
    ]);
    if (!circle && !invite) return code;
  }
  throw new Error("Could not generate a unique code");
}

/** Accepts codes typed with spaces, dashes or lower case. */
function normalizeCode(value: unknown): string {
  return requiredText(value, "Invite code", LIMITS.inviteCode).replace(/[\s-]/g, "").toUpperCase();
}

function readRole(value: unknown): "MEMBER" | "VIEWER" | "COORDINATOR" {
  const role = String(value || "").toUpperCase();
  if (role === "MEMBER" || role === "VIEWER" || role === "COORDINATOR") return role;
  throw new ValidationError("Role must be COORDINATOR, MEMBER or VIEWER");
}

// Task routes live in tasks.ts
router.use("/:circleId/shifts", taskRoutes);
router.use("/:circleId/shopping", shoppingRoutes);

// GET /api/circles — circles I belong to
router.get("/", async (req: AuthRequest, res) => {
  try {
    const memberships = await prisma.circleMember.findMany({
      where: { userId: req.userId! },
      include: { circle: { include: { _count: { select: { members: true, shifts: true } } } } },
      orderBy: { joinedAt: "desc" },
    });
    res.json(memberships.map((m) => ({ role: m.role, joinedAt: m.joinedAt, ...m.circle })));
  } catch (error) {
    fail(res, error, "List circles error", "Failed to load care circles");
  }
});

// POST /api/circles — start a circle; the creator becomes coordinator
router.post("/", async (req: AuthRequest, res) => {
  try {
    const name = requiredText(req.body?.name, "Circle name", LIMITS.name);
    const careRecipientName = requiredText(req.body?.careRecipientName, "Name of the person receiving care", LIMITS.name);
    const circle = await prisma.careCircle.create({
      data: {
        name,
        careRecipientName,
        inviteCode: await uniqueCode(),
        members: { create: { userId: req.userId!, role: "COORDINATOR" } },
      },
      include: { members: { include: { user: { select: { id: true, name: true, email: true } } } } },
    });
    res.status(201).json(circle);
  } catch (error) {
    fail(res, error, "Create circle error", "Failed to create care circle");
  }
});

// POST /api/circles/join — join with a single-use invite code, or the circle's shared code
router.post("/join", async (req: AuthRequest, res) => {
  try {
    const code = normalizeCode(req.body?.inviteCode);
    const me = req.userId!;

    const invite = await prisma.circleInvite.findUnique({ where: { code }, include: { circle: true } });
    if (invite) {
      if (invite.usedAt) throw new HttpError(410, "This invite has already been used. Ask for a new one.");
      if (invite.expiresAt < new Date()) throw new HttpError(410, "This invite has expired. Ask for a new one.");
      const existing = await prisma.circleMember.findUnique({
        where: { userId_circleId: { userId: me, circleId: invite.circleId } },
      });
      if (existing) return res.status(200).json({ message: "Already a member", circle: invite.circle });
      await prisma.$transaction([
        prisma.circleInvite.update({ where: { id: invite.id }, data: { usedAt: new Date() } }),
        prisma.circleMember.create({ data: { userId: me, circleId: invite.circleId, role: invite.role } }),
      ]);
      return res.status(201).json({ message: "Joined care circle", circle: invite.circle });
    }

    const circle = await prisma.careCircle.findUnique({ where: { inviteCode: code } });
    if (!circle) throw new HttpError(404, "That code didn't work. Check it and try again.");
    const existing = await prisma.circleMember.findUnique({
      where: { userId_circleId: { userId: me, circleId: circle.id } },
    });
    if (existing) return res.status(200).json({ message: "Already a member", circle });
    await prisma.circleMember.create({ data: { userId: me, circleId: circle.id, role: "MEMBER" } });
    res.status(201).json({ message: "Joined care circle", circle });
  } catch (error) {
    fail(res, error, "Join circle error", "Failed to join care circle");
  }
});

// GET /api/circles/:circleId/today — everything the app shows for a circle
router.get("/:circleId/today", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    const membership = await requireMember(req.userId!, circleId);
    const isCoordinator = membership.role === "COORDINATOR";

    // Make sure repeating tasks exist a few weeks ahead (normally the worker has done this).
    await extendDueSeries(circleId).catch((error) => reportError(error, "Extend series"));

    // Open tasks, plus anything from the last 14 days and the next 60.
    const from = new Date(Date.now() - 14 * 24 * 3600 * 1000);
    const to = new Date(Date.now() + 60 * 24 * 3600 * 1000);
    const circle = await prisma.careCircle.findUnique({
      where: { id: circleId },
      include: {
        members: { include: { user: { select: { id: true, name: true, email: true, phone: true } } } },
        shifts: {
          where: { OR: [{ status: "SCHEDULED" }, { scheduledAt: { gte: from, lte: to } }] },
          orderBy: { scheduledAt: "asc" },
          take: 500,
          include: SHIFT_INCLUDE,
        },
        handoffNotes: {
          orderBy: { createdAt: "desc" },
          take: 30,
          include: { author: { select: { id: true, name: true } } },
        },
        contacts: { orderBy: { createdAt: "asc" } },
        invites: {
          where: { usedAt: null, expiresAt: { gt: new Date() } },
          orderBy: { createdAt: "desc" },
        },
      },
    });
    if (!circle) throw new HttpError(404, "Care circle not found");

    // Only coordinators see the codes of pending invites.
    const invites = circle.invites.map((i) => ({ ...i, code: isCoordinator ? i.code : undefined }));
    const shoppingOpen = await prisma.shoppingItem.count({ where: { circleId, boughtAt: null } });
    res.json({ currentUserRole: membership.role, circle: { ...circle, invites }, shoppingOpen });
  } catch (error) {
    fail(res, error, "Today view error", "Failed to load care circle");
  }
});

// PUT /api/circles/:circleId/recipient — name, preferences, what they agreed to share, home address
router.put("/:circleId/recipient", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    await requireMember(req.userId!, circleId, "coordinator");
    const body = req.body ?? {};
    const data: Record<string, string | null> = {};
    if ("careRecipientName" in body) data.careRecipientName = requiredText(body.careRecipientName, "Name", LIMITS.name);
    if ("recipientPreferences" in body) {
      data.recipientPreferences = text(body.recipientPreferences, "Preferences", { max: 1000, required: false }) ?? null;
    }
    if ("sharingAgreement" in body) {
      data.sharingAgreement = text(body.sharingAgreement, "What they agreed to share", { max: 1000, required: false }) ?? null;
    }
    if ("homeAddress" in body) {
      data.homeAddress = text(body.homeAddress, "Home address", { max: 200, required: false }) ?? null;
    }
    if ("homeDirections" in body) {
      data.homeDirections = text(body.homeDirections, "How to find the house", { max: 500, required: false }) ?? null;
    }
    const circle = await prisma.careCircle.update({ where: { id: circleId }, data });
    res.json(circle);
  } catch (error) {
    fail(res, error, "Update recipient error", "Failed to save");
  }
});

// PATCH /api/circles/:circleId/members/:memberId — change someone's role
router.patch("/:circleId/members/:memberId", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    await requireMember(req.userId!, circleId, "coordinator");
    const role = readRole(req.body?.role);
    const member = await prisma.circleMember.findFirst({ where: { id: String(req.params.memberId), circleId } });
    if (!member) throw new HttpError(404, "Member not found");
    if (member.role === "COORDINATOR" && role !== "COORDINATOR") {
      const coordinators = await prisma.circleMember.count({ where: { circleId, role: "COORDINATOR" } });
      if (coordinators <= 1) throw new HttpError(409, "A circle needs at least one coordinator");
    }
    const updated = await prisma.circleMember.update({ where: { id: member.id }, data: { role } });
    res.json(updated);
  } catch (error) {
    fail(res, error, "Update member error", "Failed to change role");
  }
});

// DELETE /api/circles/:circleId/members/:memberId — remove someone's access
router.delete("/:circleId/members/:memberId", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    await requireMember(req.userId!, circleId, "coordinator");
    const member = await prisma.circleMember.findFirst({ where: { id: String(req.params.memberId), circleId } });
    if (!member) throw new HttpError(404, "Member not found");
    if (member.role === "COORDINATOR") {
      const coordinators = await prisma.circleMember.count({ where: { circleId, role: "COORDINATOR" } });
      if (coordinators <= 1) throw new HttpError(409, "A circle needs at least one coordinator");
    }
    await prisma.$transaction([
      // Their open tasks go back to "nobody has this yet" so nothing is silently dropped.
      prisma.careShift.updateMany({
        where: { circleId, assigneeId: member.userId, status: "SCHEDULED" },
        data: { assigneeId: null, ownership: "UNASSIGNED", askedAt: null, revision: { increment: 1 } },
      }),
      prisma.circleMember.delete({ where: { id: member.id } }),
    ]);
    res.json({ removed: true });
  } catch (error) {
    fail(res, error, "Remove member error", "Failed to remove member");
  }
});

// POST /api/circles/:circleId/invites — single-use invite for a phone number
router.post("/:circleId/invites", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    await requireMember(req.userId!, circleId, "coordinator");
    const phone = phoneNumber(req.body?.phone);
    const role = readRole(req.body?.role || "MEMBER");
    if (role === "COORDINATOR") throw new ValidationError("Invite as a helper or view-only, then change their role");
    const invite = await prisma.circleInvite.create({
      data: {
        phone,
        role,
        code: await uniqueCode(),
        expiresAt: new Date(Date.now() + INVITE_TTL_HOURS * 3600 * 1000),
        circleId,
        createdById: req.userId!,
      },
    });
    res.status(201).json(invite);
  } catch (error) {
    fail(res, error, "Create invite error", "Failed to create invite");
  }
});

// DELETE /api/circles/:circleId/invites/:inviteId — cancel a pending invite
router.delete("/:circleId/invites/:inviteId", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    await requireMember(req.userId!, circleId, "coordinator");
    const result = await prisma.circleInvite.deleteMany({ where: { id: String(req.params.inviteId), circleId, usedAt: null } });
    if (result.count === 0) throw new HttpError(404, "Invite not found");
    res.json({ deleted: true });
  } catch (error) {
    fail(res, error, "Cancel invite error", "Failed to cancel invite");
  }
});

// POST /api/circles/:circleId/contacts — add an emergency contact
router.post("/:circleId/contacts", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    await requireMember(req.userId!, circleId, "write");
    const contact = await prisma.emergencyContact.create({
      data: {
        name: requiredText(req.body?.name, "Name", LIMITS.name),
        phone: requiredText(req.body?.phone, "Phone number", 30),
        relationship: text(req.body?.relationship, "Relationship", { max: 60, required: false }) ?? null,
        circleId,
      },
    });
    res.status(201).json(contact);
  } catch (error) {
    fail(res, error, "Create contact error", "Failed to add contact");
  }
});

// POST /api/circles/:circleId/contacts/:contactId/checked — someone confirmed the number still works
router.post("/:circleId/contacts/:contactId/checked", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    await requireMember(req.userId!, circleId, "write");
    const result = await prisma.emergencyContact.updateMany({
      where: { id: String(req.params.contactId), circleId },
      data: { lastCheckedAt: new Date() },
    });
    if (result.count === 0) throw new HttpError(404, "Contact not found");
    res.json({ checked: true });
  } catch (error) {
    fail(res, error, "Check contact error", "Failed to update contact");
  }
});

// DELETE /api/circles/:circleId/contacts/:contactId
router.delete("/:circleId/contacts/:contactId", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    await requireMember(req.userId!, circleId, "coordinator");
    const result = await prisma.emergencyContact.deleteMany({ where: { id: String(req.params.contactId), circleId } });
    if (result.count === 0) throw new HttpError(404, "Contact not found");
    res.json({ deleted: true });
  } catch (error) {
    fail(res, error, "Delete contact error", "Failed to delete contact");
  }
});

// POST /api/circles/:circleId/handoffs — post a care update
router.post("/:circleId/handoffs", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    await requireMember(req.userId!, circleId, "write");
    const summary = requiredText(req.body?.summary, "Update", LIMITS.summary);
    const mood = String(req.body?.mood || "GOOD").toUpperCase();
    if (!VALID_MOODS.includes(mood as any)) throw new ValidationError(`mood must be one of ${VALID_MOODS.join(", ")}`);
    const note = await prisma.handoffNote.create({
      data: { summary, mood, circleId, authorId: req.userId! },
      include: { author: { select: { id: true, name: true } } },
    });
    res.status(201).json(note);
  } catch (error) {
    fail(res, error, "Create handoff error", "Failed to post update");
  }
});

// POST /api/circles/:circleId/help — "I need help" from the person's own view.
// Records an urgent update the whole circle sees. Push notifications come later.
router.post("/:circleId/help", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    await requireMember(req.userId!, circleId);
    const circle = await prisma.careCircle.findUniqueOrThrow({ where: { id: circleId } });
    const detail = text(req.body?.message, "Message", { max: 300, required: false });
    const note = await prisma.handoffNote.create({
      data: {
        summary: `${circle.careRecipientName} asked for help${detail ? `: ${detail}` : "."}`,
        mood: "NEEDS_ATTENTION",
        circleId,
        authorId: req.userId!,
      },
      include: { author: { select: { id: true, name: true } } },
    });
    const members = await prisma.circleMember.findMany({ where: { circleId }, select: { userId: true } });
    notify(
      members.map((m) => m.userId).filter((id) => id !== req.userId),
      {
        title: "Help requested",
        body: "Someone in your care circle asked for help. Open CareConnect now.",
        data: { screen: "care-log", circleId },
        urgent: true,
      }
    );
    res.status(201).json(note);
  } catch (error) {
    fail(res, error, "Help request error", "Failed to send help request");
  }
});

export default router;
