import { Router } from "express";
import { prisma } from "../lib/prisma";
import { requireMember } from "../lib/membership";
import { AuthRequest } from "../middleware/auth";
import { fail, HttpError, LIMITS, requiredText, text, ValidationError } from "../lib/validate";
import { coordinatorsOf, notify } from "../lib/push";

// Lock-screen text stays generic: no task titles, names or health details.
const ASKED_MESSAGE = { title: "You've been asked to help", body: "Open CareConnect to accept, or let the circle know you can't." };

// Mounted at /api/circles/:circleId/shifts
const router = Router({ mergeParams: true });

const CATEGORIES = ["SHIFT", "MEDICATION", "APPOINTMENT", "ERRAND"];

export const SHIFT_INCLUDE = {
  assignee: { select: { id: true, name: true, phone: true } },
  completedBy: { select: { id: true, name: true } },
} as const;

function firstName(name?: string | null) {
  return name?.trim().split(/\s+/)[0] ?? "Someone";
}

async function loadShift(circleId: string, shiftId: string) {
  const shift = await prisma.careShift.findFirst({ where: { id: shiftId, circleId }, include: SHIFT_INCLUDE });
  if (!shift) throw new HttpError(404, "Task not found");
  return shift;
}

/** A member who can be asked to do work (not view-only). */
async function helperInCircle(circleId: string, userId: string) {
  const m = await prisma.circleMember.findUnique({
    where: { userId_circleId: { userId, circleId } },
    include: { user: { select: { id: true, name: true } } },
  });
  if (!m || m.role === "VIEWER") throw new ValidationError("That person can't be asked to do tasks");
  return m;
}

// POST /api/circles/:circleId/shifts — create a task
// assigneeId: omitted = me, null = nobody yet, someone else = asked (they still need to accept)
router.post("/", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    const me = req.userId!;
    await requireMember(me, circleId, "write");

    const title = requiredText(req.body?.title, "Title", LIMITS.title);
    const notes = text(req.body?.notes, "Instructions", { max: LIMITS.notes, required: false });
    const location = text(req.body?.location, "Location", { max: 200, required: false });
    const category = String(req.body?.category || "SHIFT").toUpperCase();
    if (!CATEGORIES.includes(category)) throw new ValidationError(`category must be one of ${CATEGORIES.join(", ")}`);
    const scheduledAt = new Date(req.body?.scheduledAt);
    if (!req.body?.scheduledAt || Number.isNaN(scheduledAt.getTime())) {
      throw new ValidationError("scheduledAt must be a valid date and time");
    }

    let assigneeId: string | null = me;
    if (req.body && "assigneeId" in req.body) assigneeId = req.body.assigneeId ? String(req.body.assigneeId) : null;
    let ownership = "UNASSIGNED";
    let askedName: string | null = null;
    if (assigneeId === me) ownership = "ACCEPTED";
    else if (assigneeId) {
      const m = await helperInCircle(circleId, assigneeId);
      ownership = "ASKED";
      askedName = m.user.name;
    }

    const shift = await prisma.$transaction(async (tx) => {
      const created = await tx.careShift.create({
        data: {
          title,
          category,
          scheduledAt,
          notes: notes ?? null,
          location: location ?? null,
          circleId,
          assigneeId,
          ownership,
          askedAt: ownership === "ASKED" ? new Date() : null,
          createdById: me,
        },
        include: SHIFT_INCLUDE,
      });
      await tx.taskEvent.create({ data: { type: "CREATED", shiftId: created.id, circleId, actorId: me } });
      if (ownership === "ASKED") {
        await tx.taskEvent.create({
          data: { type: "ASKED", message: firstName(askedName), shiftId: created.id, circleId, actorId: me },
        });
      }
      return created;
    });
    if (ownership === "ASKED" && assigneeId) {
      notify([assigneeId], { ...ASKED_MESSAGE, data: { screen: "task", circleId, shiftId: shift.id } });
    }
    res.status(201).json(shift);
  } catch (error) {
    fail(res, error, "Create task error", "Failed to create task");
  }
});

// GET /api/circles/:circleId/shifts/:shiftId — task with its history
router.get("/:shiftId", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    await requireMember(req.userId!, circleId);
    const shift = await loadShift(circleId, String(req.params.shiftId));
    const events = await prisma.taskEvent.findMany({
      where: { shiftId: shift.id },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { actor: { select: { id: true, name: true } } },
    });
    res.json({ shift, events });
  } catch (error) {
    fail(res, error, "Task detail error", "Failed to load task");
  }
});

type Action = "accept" | "decline" | "claim" | "release" | "ask" | "complete" | "reopen" | "remind";

// POST /api/circles/:circleId/shifts/:shiftId/actions — change who has a task or its status
router.post("/:shiftId/actions", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    const me = req.userId!;
    const membership = await requireMember(me, circleId, "write");
    const isCoordinator = membership.role === "COORDINATOR";
    const shift = await loadShift(circleId, String(req.params.shiftId));
    const action = String(req.body?.action) as Action;
    const expected = req.body?.expectedRevision;

    if (expected !== undefined && Number(expected) !== shift.revision) {
      throw new HttpError(409, "Someone changed this task while you were looking", { current: shift });
    }

    const open = shift.status !== "COMPLETED";
    const mine = shift.assigneeId === me;
    let data: Record<string, unknown> = {};
    let event: { type: string; message?: string | null } | null = null;

    switch (action) {
      case "accept":
        if (!open || shift.ownership !== "ASKED" || !mine) throw new HttpError(409, "This task isn't waiting for your answer");
        data = { ownership: "ACCEPTED" };
        event = { type: "ACCEPTED" };
        break;

      case "decline": {
        if (!open || shift.ownership !== "ASKED" || !mine) throw new HttpError(409, "This task isn't waiting for your answer");
        const reason = requiredText(req.body?.reason, "Reason", 300);
        data = { ownership: "UNASSIGNED", assigneeId: null, askedAt: null };
        event = { type: "DECLINED", message: reason };
        break;
      }

      case "claim":
        if (!open || shift.ownership !== "UNASSIGNED") throw new HttpError(409, "Someone already has this task");
        data = { ownership: "ACCEPTED", assigneeId: me, askedAt: null };
        event = { type: "CLAIMED" };
        break;

      case "release":
        if (!open || shift.ownership !== "ACCEPTED" || !mine) throw new HttpError(409, "You don't have this task");
        data = { ownership: "UNASSIGNED", assigneeId: null, askedAt: null };
        event = { type: "RELEASED" };
        break;

      case "ask": {
        if (!open) throw new HttpError(409, "This task is already done");
        if (!isCoordinator && !(mine && shift.ownership === "ACCEPTED")) {
          throw new HttpError(403, "Only a coordinator or the person who has this task can hand it on");
        }
        const target = String(req.body?.assigneeId || "");
        if (!target) throw new ValidationError("Choose who to ask");
        if (target === me) {
          data = { ownership: "ACCEPTED", assigneeId: me, askedAt: null };
          event = { type: "CLAIMED" };
        } else {
          const m = await helperInCircle(circleId, target);
          data = { ownership: "ASKED", assigneeId: target, askedAt: new Date() };
          event = { type: "ASKED", message: firstName(m.user.name) };
        }
        break;
      }

      case "complete": {
        if (!open) throw new HttpError(409, "This task is already done");
        const allowed = mine || isCoordinator || shift.ownership === "UNASSIGNED";
        if (!allowed) throw new HttpError(403, "Only the person who has this task or a coordinator can mark it done");
        const via = text(req.body?.via, "via", { max: 60, required: false });
        data = {
          status: "COMPLETED",
          completedAt: new Date(),
          completedById: me,
          ...(shift.ownership === "UNASSIGNED" ? { ownership: "ACCEPTED", assigneeId: me } : {}),
        };
        event = { type: "COMPLETED", message: via ?? null };
        break;
      }

      case "reopen":
        if (open) throw new HttpError(409, "This task isn't done");
        if (shift.completedById !== me && !isCoordinator) throw new HttpError(403, "Only the person who finished it or a coordinator can undo this");
        data = { status: "SCHEDULED", completedAt: null, completedById: null };
        event = { type: "REOPENED" };
        break;

      case "remind":
        if (!open || shift.ownership !== "ASKED") throw new HttpError(409, "Nobody is waiting to answer this task");
        event = { type: "REMINDED", message: firstName(shift.assignee?.name) };
        break;

      default:
        throw new ValidationError("Unknown action");
    }

    const updated = await prisma.$transaction(async (tx) => {
      // Only apply if nobody changed the task in the meantime.
      const result = await tx.careShift.updateMany({
        where: { id: shift.id, revision: shift.revision },
        data: { ...data, revision: { increment: 1 } },
      });
      if (result.count === 0) throw new HttpError(409, "Someone changed this task while you were looking");
      if (event) await tx.taskEvent.create({ data: { ...event, shiftId: shift.id, circleId, actorId: me } });
      return tx.careShift.findUniqueOrThrow({ where: { id: shift.id }, include: SHIFT_INCLUDE });
    });

    const tapData = { screen: "task", circleId, shiftId: shift.id };
    const others = (ids: string[]) => ids.filter((id) => id !== me);
    if (event?.type === "ASKED" && updated.assigneeId) {
      notify([updated.assigneeId], { ...ASKED_MESSAGE, data: tapData });
    } else if (event?.type === "REMINDED" && updated.assigneeId) {
      notify([updated.assigneeId], { title: "Reminder: you've been asked to help", body: ASKED_MESSAGE.body, data: tapData });
    } else if (event?.type === "DECLINED" || event?.type === "RELEASED") {
      notify(others(await coordinatorsOf(circleId, shift.createdById)), {
        title: "A task needs someone",
        body: "Someone can't do a task any more. Open CareConnect to ask someone else.",
        data: tapData,
      });
    }
    res.json(updated);
  } catch (error) {
    fail(res, error, "Task action error", "Failed to update task");
  }
});

// POST /api/circles/:circleId/shifts/:shiftId/notes — add a note to the task's history
router.post("/:shiftId/notes", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    await requireMember(req.userId!, circleId, "write");
    const shift = await loadShift(circleId, String(req.params.shiftId));
    const message = requiredText(req.body?.message, "Note", 500);
    const event = await prisma.taskEvent.create({
      data: { type: "NOTE", message, shiftId: shift.id, circleId, actorId: req.userId! },
      include: { actor: { select: { id: true, name: true } } },
    });
    res.status(201).json(event);
  } catch (error) {
    fail(res, error, "Task note error", "Failed to add note");
  }
});

// DELETE /api/circles/:circleId/shifts/:shiftId — coordinator or the person who created it
router.delete("/:shiftId", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    const membership = await requireMember(req.userId!, circleId, "write");
    const shift = await loadShift(circleId, String(req.params.shiftId));
    if (membership.role !== "COORDINATOR" && shift.createdById !== req.userId) {
      throw new HttpError(403, "Only a coordinator or the person who added it can delete this task");
    }
    await prisma.careShift.delete({ where: { id: shift.id } });
    res.json({ deleted: true, id: shift.id });
  } catch (error) {
    fail(res, error, "Delete task error", "Failed to delete task");
  }
});

export default router;
