import { Router } from "express";
import crypto from "crypto";
import { prisma } from "../lib/prisma";
import { requireAuth, AuthRequest } from "../middleware/auth";

const router = Router();

// All circle routes require authentication
router.use(requireAuth);

function generateInviteCode(): string {
  return crypto.randomBytes(3).toString("hex").toUpperCase(); // e.g. "A4F91C"
}

// GET /api/circles - List all Care Circles the authenticated user belongs to
router.get("/", async (req: AuthRequest, res) => {
  try {
    const memberships = await prisma.circleMember.findMany({
      where: { userId: req.userId! },
      include: {
        circle: {
          include: {
            _count: { select: { members: true, shifts: true } },
          },
        },
      },
      orderBy: { joinedAt: "desc" },
    });

    res.json(
      memberships.map((m) => ({
        role: m.role,
        joinedAt: m.joinedAt,
        ...m.circle,
      }))
    );
  } catch (error) {
    console.error("List circles error:", error);
    res.status(500).json({ error: "Failed to load Care Circles" });
  }
});

// POST /api/circles - Create a new private family Care Circle
router.post("/", async (req: AuthRequest, res) => {
  try {
    const { name, careRecipientName } = req.body;
    if (!name || !careRecipientName) {
      return res.status(400).json({ error: "Circle name and careRecipientName are required" });
    }

    const circle = await prisma.careCircle.create({
      data: {
        name: String(name).trim(),
        careRecipientName: String(careRecipientName).trim(),
        inviteCode: generateInviteCode(),
        members: {
          create: {
            userId: req.userId!,
            role: "COORDINATOR",
          },
        },
      },
      include: {
        members: { include: { user: { select: { id: true, name: true, email: true } } } },
      },
    });

    res.status(201).json(circle);
  } catch (error) {
    console.error("Create circle error:", error);
    res.status(500).json({ error: "Failed to create Care Circle" });
  }
});

// POST /api/circles/join - Join an existing Care Circle via 6-character inviteCode
router.post("/join", async (req: AuthRequest, res) => {
  try {
    const { inviteCode } = req.body;
    if (!inviteCode) {
      return res.status(400).json({ error: "inviteCode is required" });
    }

    const circle = await prisma.careCircle.findUnique({
      where: { inviteCode: String(inviteCode).trim().toUpperCase() },
    });

    if (!circle) {
      return res.status(404).json({ error: "Invalid invite code" });
    }

    const existingMember = await prisma.circleMember.findUnique({
      where: { userId_circleId: { userId: req.userId!, circleId: circle.id } },
    });

    if (existingMember) {
      return res.status(200).json({ message: "Already a member", circle });
    }

    await prisma.circleMember.create({
      data: {
        userId: req.userId!,
        circleId: circle.id,
        role: "MEMBER",
      },
    });

    res.status(201).json({ message: "Joined Care Circle", circle });
  } catch (error) {
    console.error("Join circle error:", error);
    res.status(500).json({ error: "Failed to join Care Circle" });
  }
});

// GET /api/circles/:circleId/today - Get Today View (members, shifts, latest handoff notes)
router.get("/:circleId/today", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);

    const membership = await prisma.circleMember.findUnique({
      where: { userId_circleId: { userId: req.userId!, circleId } },
    });
    if (!membership) {
      return res.status(403).json({ error: "You are not a member of this Care Circle" });
    }

    const circle = await prisma.careCircle.findUnique({
      where: { id: circleId },
      include: {
        members: {
          include: { user: { select: { id: true, name: true, email: true } } },
        },
        shifts: {
          orderBy: { scheduledAt: "asc" },
          include: { assignee: { select: { id: true, name: true } } },
        },
        handoffNotes: {
          orderBy: { createdAt: "desc" },
          take: 10,
          include: { author: { select: { id: true, name: true } } },
        },
      },
    });

    res.json({ currentUserRole: membership.role, circle });
  } catch (error) {
    console.error("Today view error:", error);
    res.status(500).json({ error: "Failed to load Care Circle Today View" });
  }
});

// POST /api/circles/:circleId/shifts - Add a shift, medication check, appointment, or errand
router.post("/:circleId/shifts", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    const { title, category, scheduledAt, assigneeId, notes } = req.body;

    const membership = await prisma.circleMember.findUnique({
      where: { userId_circleId: { userId: req.userId!, circleId } },
    });
    if (!membership || membership.role === "VIEWER") {
      return res.status(403).json({ error: "Insufficient permissions to add shifts" });
    }

    if (!title || !scheduledAt) {
      return res.status(400).json({ error: "title and scheduledAt (ISO date string) are required" });
    }

    const shift = await prisma.careShift.create({
      data: {
        title: String(title).trim(),
        category: category || "SHIFT",
        scheduledAt: new Date(scheduledAt),
        notes: notes ? String(notes).trim() : null,
        circleId,
        assigneeId: assigneeId || req.userId!,
      },
      include: { assignee: { select: { id: true, name: true } } },
    });

    res.status(201).json(shift);
  } catch (error) {
    console.error("Create shift error:", error);
    res.status(500).json({ error: "Failed to create shift" });
  }
});

// PATCH /api/circles/:circleId/shifts/:shiftId/status - Toggle shift status (SCHEDULED | COMPLETED | MISSED)
router.patch("/:circleId/shifts/:shiftId/status", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    const shiftId = String(req.params.shiftId);
    const { status } = req.body;

    const membership = await prisma.circleMember.findUnique({
      where: { userId_circleId: { userId: req.userId!, circleId } },
    });
    if (!membership || membership.role === "VIEWER") {
      return res.status(403).json({ error: "Insufficient permissions to update shifts" });
    }

    if (!["SCHEDULED", "COMPLETED", "MISSED"].includes(status)) {
      return res.status(400).json({ error: "status must be SCHEDULED, COMPLETED, or MISSED" });
    }

    const updated = await prisma.careShift.update({
      where: { id: shiftId },
      data: { status },
      include: { assignee: { select: { id: true, name: true } } },
    });

    res.json(updated);
  } catch (error) {
    console.error("Update shift status error:", error);
    res.status(500).json({ error: "Failed to update shift status" });
  }
});

// POST /api/circles/:circleId/handoffs - Post a structured shift handoff note
router.post("/:circleId/handoffs", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    const { summary, mood } = req.body;

    const membership = await prisma.circleMember.findUnique({
      where: { userId_circleId: { userId: req.userId!, circleId } },
    });
    if (!membership || membership.role === "VIEWER") {
      return res.status(403).json({ error: "Insufficient permissions to post handoff notes" });
    }

    if (!summary) {
      return res.status(400).json({ error: "summary is required" });
    }

    const note = await prisma.handoffNote.create({
      data: {
        summary: String(summary).trim(),
        mood: mood || "GOOD",
        circleId,
        authorId: req.userId!,
      },
      include: { author: { select: { id: true, name: true } } },
    });

    res.status(201).json(note);
  } catch (error) {
    console.error("Create handoff note error:", error);
    res.status(500).json({ error: "Failed to create handoff note" });
  }
});

export default router;
