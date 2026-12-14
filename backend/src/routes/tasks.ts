import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { requireMember } from "../lib/membership";
import { AuthRequest } from "../middleware/auth";
import { fail, HttpError, LIMITS, requiredText, text, ValidationError } from "../lib/validate";
import { coordinatorsOf, notify } from "../lib/push";
import { clearFutureOccurrences, extendSeries } from "../lib/series";
import { addDays, DATE_RE, localDate, localTime } from "../lib/time";

// Lock-screen text stays generic: no task titles, names or health details.
const ASKED_MESSAGE = {
  title: "You've been asked to help",
  body: "Open CareConnect to accept, or let the circle know you can't.",
  kind: "asked" as const,
};

// Mounted at /api/circles/:circleId/shifts
const router = Router({ mergeParams: true });

const CATEGORIES = ["SHIFT", "MEDICATION", "APPOINTMENT", "ERRAND", "TRANSPORT"];
const RESULTS = ["DONE", "NOT_DONE"];

export const SHIFT_INCLUDE = {
  assignee: { select: { id: true, name: true, phone: true } },
  completedBy: { select: { id: true, name: true } },
  series: {
    select: { id: true, frequency: true, weekdays: true, timeOfDay: true, endDate: true, ownership: true, assigneeId: true },
  },
  // An appointment's lift(s), and the appointment a lift is for
  transports: {
    where: { status: { not: "CANCELLED" } },
    select: { id: true, ownership: true, status: true, scheduledAt: true, assignee: { select: { id: true, name: true } } },
  },
  transportFor: { select: { id: true, title: true, scheduledAt: true, location: true } },
} as const;

/** { minutesBefore: 15–240, assigneeId?: string | null } → the lift's time and who is asked. */
function readTransport(value: unknown) {
  if (!value) return null;
  const t = value as { minutesBefore?: unknown; assigneeId?: unknown };
  const minutesBefore = Number(t.minutesBefore ?? 45);
  if (!Number.isFinite(minutesBefore) || minutesBefore < 15 || minutesBefore > 240) {
    throw new ValidationError("A lift must leave between 15 minutes and 4 hours before the appointment");
  }
  return { minutesBefore, assigneeId: t.assigneeId ? String(t.assigneeId) : null };
}

/** Creates the lift task for an appointment inside a transaction. */
async function createLift(
  tx: Prisma.TransactionClient,
  appointment: { id: string; title: string; scheduledAt: Date; location: string | null; circleId: string },
  lift: { minutesBefore: number; assigneeId: string | null },
  me: string,
  askedName: string | null
) {
  const ownership = !lift.assigneeId ? "UNASSIGNED" : lift.assigneeId === me ? "ACCEPTED" : "ASKED";
  const created = await tx.careShift.create({
    data: {
      title: `Lift to ${appointment.title}`,
      category: "TRANSPORT",
      scheduledAt: new Date(appointment.scheduledAt.getTime() - lift.minutesBefore * 60_000),
      location: appointment.location,
      circleId: appointment.circleId,
      assigneeId: lift.assigneeId,
      ownership,
      askedAt: ownership === "ASKED" ? new Date() : null,
      createdById: me,
      transportForId: appointment.id,
    },
  });
  await tx.taskEvent.create({ data: { type: "CREATED", message: "lift", shiftId: created.id, circleId: appointment.circleId, actorId: me } });
  if (ownership === "ASKED") {
    await tx.taskEvent.create({
      data: { type: "ASKED", message: firstName(askedName), shiftId: created.id, circleId: appointment.circleId, actorId: me },
    });
  }
  return created;
}

function firstName(name?: string | null) {
  return name?.trim().split(/\s+/)[0] ?? "Someone";
}

async function loadShift(circleId: string, shiftId: string) {
  const shift = await prisma.careShift.findFirst({ where: { id: shiftId, circleId }, include: SHIFT_INCLUDE });
  if (!shift) throw new HttpError(404, "Task not found");
  return shift;
}

async function circleZone(circleId: string) {
  const c = await prisma.careCircle.findUnique({ where: { id: circleId }, select: { timezone: true } });
  return c?.timezone ?? "Africa/Johannesburg";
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

function optionalDate(value: unknown, label: string) {
  if (value === undefined || value === null || value === "") return null;
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) throw new ValidationError(`${label} must be a valid date and time`);
  return d;
}

/** { frequency: "DAILY" | "WEEKLY", weekdays?: number[], until?: "YYYY-MM-DD" } */
function readRepeat(value: unknown) {
  if (!value) return null;
  const r = value as { frequency?: string; weekdays?: unknown; until?: unknown };
  const frequency = String(r.frequency || "").toUpperCase();
  if (!["DAILY", "WEEKLY"].includes(frequency)) throw new ValidationError("Repeat must be daily or weekly");
  const weekdays = Array.isArray(r.weekdays) ? [...new Set(r.weekdays.map(Number))].filter((d) => d >= 0 && d <= 6) : [];
  if (frequency === "WEEKLY" && weekdays.length === 0) throw new ValidationError("Choose at least one day of the week");
  const until = r.until ? String(r.until) : null;
  if (until && !DATE_RE.test(until)) throw new ValidationError("The end date must look like 2026-12-31");
  return { frequency, weekdays: weekdays.sort(), until };
}

// POST /api/circles/:circleId/shifts — create a task, or a repeating task
// assigneeId: omitted = me, null = nobody yet, someone else = asked (they still need to accept)
router.post("/", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    const me = req.userId!;
    await requireMember(me, circleId, "write");
    const body = req.body ?? {};

    const title = requiredText(body.title, "Title", LIMITS.title);
    const notes = text(body.notes, "Instructions", { max: LIMITS.notes, required: false }) ?? null;
    const location = text(body.location, "Location", { max: 200, required: false }) ?? null;
    const source = text(body.source, "Where the instruction comes from", { max: 200, required: false }) ?? null;
    const category = String(body.category || "SHIFT").toUpperCase();
    if (!CATEGORIES.includes(category)) throw new ValidationError(`category must be one of ${CATEGORIES.join(", ")}`);
    const provider = category === "APPOINTMENT" ? text(body.provider, "Clinic or doctor", { max: 200, required: false }) ?? null : null;
    const scheduledAt = optionalDate(body.scheduledAt, "scheduledAt");
    if (!scheduledAt) throw new ValidationError("scheduledAt must be a valid date and time");
    const repeat = readRepeat(body.repeat);
    const lift = category === "APPOINTMENT" && !repeat ? readTransport(body.transport) : null;
    let liftName: string | null = null;
    if (lift?.assigneeId && lift.assigneeId !== me) liftName = (await helperInCircle(circleId, lift.assigneeId)).user.name;
    const respondBy = repeat ? null : optionalDate(body.respondBy, "Answer-by time");
    if (respondBy && respondBy.getTime() <= Date.now()) throw new ValidationError("The answer-by time has already passed");

    let assigneeId: string | null = me;
    if ("assigneeId" in body) assigneeId = body.assigneeId ? String(body.assigneeId) : null;
    let ownership = "UNASSIGNED";
    let askedName: string | null = null;
    if (assigneeId === me) ownership = "ACCEPTED";
    else if (assigneeId) {
      const m = await helperInCircle(circleId, assigneeId);
      ownership = "ASKED";
      askedName = m.user.name;
    }

    let shift;
    // Filled in inside the transaction when the lift asks someone.
    const liftAsked: { userId?: string; shiftId?: string } = {};
    if (repeat) {
      const zone = await circleZone(circleId);
      const startDate = localDate(scheduledAt, zone);
      if (repeat.until && repeat.until < startDate) throw new ValidationError("The end date is before the first day");
      shift = await prisma.$transaction(async (tx) => {
        const series = await tx.taskSeries.create({
          data: {
            title,
            category,
            notes,
            location,
            source,
            frequency: repeat.frequency,
            weekdays: repeat.weekdays,
            timeOfDay: localTime(scheduledAt, zone),
            startDate,
            endDate: repeat.until,
            assigneeId,
            ownership,
            createdById: me,
            circleId,
          },
        });
        await extendSeries(series, zone, tx);
        const firstOne = await tx.careShift.findFirst({
          where: { seriesId: series.id },
          orderBy: { scheduledAt: "asc" },
          include: SHIFT_INCLUDE,
        });
        if (!firstOne) throw new ValidationError("Those days don't include any date in the next few weeks");
        await tx.taskEvent.create({ data: { type: "CREATED", message: "repeating", shiftId: firstOne.id, circleId, actorId: me } });
        if (ownership === "ASKED") {
          await tx.taskEvent.create({
            data: { type: "ASKED", message: firstName(askedName), shiftId: firstOne.id, circleId, actorId: me },
          });
        }
        return firstOne;
      });
    } else {
      shift = await prisma.$transaction(async (tx) => {
        const created = await tx.careShift.create({
          data: {
            title,
            category,
            scheduledAt,
            notes,
            location,
            source,
            provider,
            needsTransport: !!lift,
            circleId,
            assigneeId,
            ownership,
            askedAt: ownership === "ASKED" ? new Date() : null,
            respondBy: ownership === "ASKED" ? respondBy : null,
            createdById: me,
          },
        });
        await tx.taskEvent.create({ data: { type: "CREATED", shiftId: created.id, circleId, actorId: me } });
        if (ownership === "ASKED") {
          await tx.taskEvent.create({
            data: { type: "ASKED", message: firstName(askedName), shiftId: created.id, circleId, actorId: me },
          });
        }
        if (lift) {
          const liftTask = await createLift(tx, created, lift, me, liftName);
          if (liftTask.ownership === "ASKED" && liftTask.assigneeId) {
            Object.assign(liftAsked, { userId: liftTask.assigneeId, shiftId: liftTask.id });
          }
        }
        return tx.careShift.findUniqueOrThrow({ where: { id: created.id }, include: SHIFT_INCLUDE });
      });
    }
    if (ownership === "ASKED" && assigneeId) {
      notify([assigneeId], { ...ASKED_MESSAGE, data: { screen: "task", circleId, shiftId: shift.id } });
    }
    if (liftAsked.userId && liftAsked.shiftId) {
      notify([liftAsked.userId], { ...ASKED_MESSAGE, data: { screen: "task", circleId, shiftId: liftAsked.shiftId } });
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

type Action =
  | "accept"
  | "decline"
  | "claim"
  | "release"
  | "ask"
  | "complete"
  | "reopen"
  | "remind"
  | "acknowledge"
  | "cancel"
  | "amend";

// POST /api/circles/:circleId/shifts/:shiftId/actions — change who has a task or its status
// scope: "series" applies accept / decline / ask to every future occurrence of a repeating task
router.post("/:shiftId/actions", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    const me = req.userId!;
    const membership = await requireMember(me, circleId, "write");
    const isCoordinator = membership.role === "COORDINATOR";
    const shift = await loadShift(circleId, String(req.params.shiftId));
    const action = String(req.body?.action) as Action;
    const expected = req.body?.expectedRevision;
    const wholeSeries = req.body?.scope === "series" && !!shift.seriesId;

    if (expected !== undefined && Number(expected) !== shift.revision) {
      throw new HttpError(409, "Someone changed this task while you were looking", { current: shift });
    }

    const open = shift.status === "SCHEDULED";
    const mine = shift.assigneeId === me;
    let data: Prisma.CareShiftUncheckedUpdateManyInput = {};
    let event: { type: string; message?: string | null } | null = null;
    // Extra work on the repeating task and its future occurrences, run in the same transaction.
    let seriesUpdate: ((tx: Prisma.TransactionClient) => Promise<unknown>) | null = null;
    const future = { seriesId: shift.seriesId, scheduledAt: { gt: shift.scheduledAt }, status: "SCHEDULED" };

    switch (action) {
      case "accept":
        if (!open || shift.ownership !== "ASKED" || !mine) throw new HttpError(409, "This task isn't waiting for your answer");
        data = { ownership: "ACCEPTED", respondBy: null };
        event = { type: "ACCEPTED", message: wholeSeries ? "every repeat" : null };
        if (wholeSeries) {
          seriesUpdate = async (tx) => {
            await tx.taskSeries.update({ where: { id: shift.seriesId! }, data: { ownership: "ACCEPTED", revision: { increment: 1 } } });
            await tx.careShift.updateMany({
              where: { ...future, ownership: "ASKED", assigneeId: me },
              data: { ownership: "ACCEPTED", revision: { increment: 1 } },
            });
          };
        }
        break;

      case "decline": {
        if (!open || shift.ownership !== "ASKED" || !mine) throw new HttpError(409, "This task isn't waiting for your answer");
        const reason = requiredText(req.body?.reason, "Reason", 300);
        data = { ownership: "UNASSIGNED", assigneeId: null, askedAt: null, respondBy: null };
        event = { type: "DECLINED", message: reason };
        if (wholeSeries) {
          seriesUpdate = async (tx) => {
            await tx.taskSeries.update({
              where: { id: shift.seriesId! },
              data: { ownership: "UNASSIGNED", assigneeId: null, revision: { increment: 1 } },
            });
            await tx.careShift.updateMany({
              where: { ...future, ownership: "ASKED", assigneeId: me },
              data: { ownership: "UNASSIGNED", assigneeId: null, askedAt: null, revision: { increment: 1 } },
            });
          };
        }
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
        if (!open) throw new HttpError(409, "This task is already closed");
        if (!isCoordinator && !(mine && shift.ownership === "ACCEPTED")) {
          throw new HttpError(403, "Only a coordinator or the person who has this task can hand it on");
        }
        const target = String(req.body?.assigneeId || "");
        if (!target) throw new ValidationError("Choose who to ask");
        const respondBy = wholeSeries ? null : optionalDate(req.body?.respondBy, "Answer-by time");
        if (respondBy && respondBy.getTime() <= Date.now()) throw new ValidationError("The answer-by time has already passed");
        let ownership = "ACCEPTED";
        if (target === me) {
          data = { ownership, assigneeId: me, askedAt: null, respondBy: null };
          event = { type: "CLAIMED" };
        } else {
          const m = await helperInCircle(circleId, target);
          ownership = "ASKED";
          data = { ownership, assigneeId: target, askedAt: new Date(), respondBy };
          event = { type: "ASKED", message: firstName(m.user.name) };
        }
        if (wholeSeries) {
          if (!isCoordinator) throw new HttpError(403, "Only a coordinator can hand on every repeat");
          seriesUpdate = async (tx) => {
            await tx.taskSeries.update({
              where: { id: shift.seriesId! },
              data: { ownership, assigneeId: target, revision: { increment: 1 } },
            });
            await tx.careShift.updateMany({
              where: future,
              data: { ownership, assigneeId: target, askedAt: ownership === "ASKED" ? new Date() : null, revision: { increment: 1 } },
            });
          };
        }
        break;
      }

      case "complete": {
        if (!open) throw new HttpError(409, "This task is already closed");
        const allowed = mine || isCoordinator || shift.ownership === "UNASSIGNED";
        if (!allowed) throw new HttpError(403, "Only the person who has this task or a coordinator can mark it done");
        const via = text(req.body?.via, "via", { max: 60, required: false });
        const result = String(req.body?.result || "DONE").toUpperCase();
        if (!RESULTS.includes(result)) throw new ValidationError("result must be DONE or NOT_DONE");
        const outcome = text(req.body?.outcome, "What happened", { max: 500, required: result === "NOT_DONE" }) ?? null;
        data = {
          status: "COMPLETED",
          completedAt: new Date(),
          completedById: me,
          result,
          outcome,
          ...(shift.ownership === "UNASSIGNED" ? { ownership: "ACCEPTED", assigneeId: me } : {}),
        };
        event = { type: "COMPLETED", message: result === "NOT_DONE" ? `Not done: ${outcome}` : outcome ?? via ?? null };
        break;
      }

      case "reopen":
        if (open) throw new HttpError(409, "This task is still open");
        if (shift.status === "CANCELLED") {
          if (!isCoordinator && shift.createdById !== me) throw new HttpError(403, "Only a coordinator or the person who added it can restore it");
          data = { status: "SCHEDULED", cancelledAt: null, cancelReason: null };
        } else {
          if (shift.completedById !== me && !isCoordinator) throw new HttpError(403, "Only the person who finished it or a coordinator can undo this");
          data = { status: "SCHEDULED", completedAt: null, completedById: null, result: null, outcome: null };
        }
        event = { type: "REOPENED" };
        break;

      case "remind":
        if (!open || shift.ownership !== "ASKED") throw new HttpError(409, "Nobody is waiting to answer this task");
        event = { type: "REMINDED", message: firstName(shift.assignee?.name) };
        break;

      case "acknowledge":
        // "Seen" is not "done": it only records that the reminder reached the person.
        if (!open || !mine) throw new HttpError(409, "Only the person who has this task can mark the reminder seen");
        if (shift.acknowledgedAt) throw new HttpError(409, "Already marked as seen");
        data = { acknowledgedAt: new Date() };
        event = { type: "ACKNOWLEDGED" };
        break;

      case "cancel": {
        if (!open) throw new HttpError(409, "This task is already closed");
        if (!isCoordinator && shift.createdById !== me) throw new HttpError(403, "Only a coordinator or the person who added it can cancel it");
        const reason = requiredText(req.body?.reason, "Reason", 300);
        data = { status: "CANCELLED", cancelledAt: new Date(), cancelReason: reason, respondBy: null };
        event = { type: "CANCELLED", message: reason };
        break;
      }

      case "amend": {
        // Corrections are added to the history; the original record stays.
        if (shift.status !== "COMPLETED") throw new HttpError(409, "Only a finished task can be corrected");
        if (shift.completedById !== me && !isCoordinator) throw new HttpError(403, "Only the person who finished it or a coordinator can correct it");
        const note = requiredText(req.body?.note, "Correction", 500);
        event = { type: "AMENDED", message: note };
        break;
      }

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
      if (seriesUpdate) await seriesUpdate(tx);
      if (event) await tx.taskEvent.create({ data: { ...event, shiftId: shift.id, circleId, actorId: me } });
      // Cancelling an appointment cancels its open lifts too, with the reason.
      if (event?.type === "CANCELLED" && shift.transports.length) {
        const openLifts = shift.transports.filter((t) => t.status === "SCHEDULED").map((t) => t.id);
        if (openLifts.length) {
          await tx.careShift.updateMany({
            where: { id: { in: openLifts } },
            data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: `Appointment cancelled: ${event.message}`, revision: { increment: 1 } },
          });
          await tx.taskEvent.createMany({
            data: openLifts.map((id) => ({ type: "CANCELLED", message: "Appointment cancelled", shiftId: id, circleId, actorId: me })),
          });
        }
      }
      return tx.careShift.findUniqueOrThrow({ where: { id: shift.id }, include: SHIFT_INCLUDE });
    });

    const tapData = { screen: "task", circleId, shiftId: shift.id };
    const others = (ids: string[]) => ids.filter((id) => id !== me);
    if (event?.type === "ASKED" && updated.assigneeId) {
      notify([updated.assigneeId], { ...ASKED_MESSAGE, data: tapData });
    } else if (event?.type === "REMINDED" && updated.assigneeId) {
      notify([updated.assigneeId], { title: "Reminder: you've been asked to help", body: ASKED_MESSAGE.body, data: tapData, kind: "asked" });
    } else if (event?.type === "DECLINED" || event?.type === "RELEASED") {
      notify(others(await coordinatorsOf(circleId, shift.createdById)), {
        title: "A task needs someone",
        body: "Someone can't do a task any more. Open CareConnect to ask someone else.",
        data: tapData,
      });
    } else if (event?.type === "CANCELLED" && shift.assigneeId && shift.assigneeId !== me) {
      notify([shift.assigneeId], { title: "A task was cancelled", body: "Open CareConnect to see what changed.", data: tapData });
    }
    res.json(updated);
  } catch (error) {
    fail(res, error, "Task action error", "Failed to update task");
  }
});

// PATCH /api/circles/:circleId/shifts/:shiftId — edit a task
// scope: "this" (default) or "future" for a repeating task (this one and all later ones)
router.patch("/:shiftId", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    const me = req.userId!;
    const membership = await requireMember(me, circleId, "write");
    const shift = await loadShift(circleId, String(req.params.shiftId));
    if (membership.role !== "COORDINATOR" && shift.createdById !== me) {
      throw new HttpError(403, "Only a coordinator or the person who added it can change this task");
    }
    if (shift.status !== "SCHEDULED") throw new HttpError(409, "A closed task can't be changed. Add a correction instead.");
    const body = req.body ?? {};
    if (body.expectedRevision !== undefined && Number(body.expectedRevision) !== shift.revision) {
      throw new HttpError(409, "Someone changed this task while you were looking", { current: shift });
    }

    const changes: Prisma.CareShiftUpdateManyMutationInput = {};
    const changed: string[] = [];
    if ("title" in body) (changes.title = requiredText(body.title, "Title", LIMITS.title)), changed.push("title");
    if ("notes" in body) (changes.notes = text(body.notes, "Instructions", { max: LIMITS.notes, required: false }) ?? null), changed.push("instructions");
    if ("location" in body) (changes.location = text(body.location, "Location", { max: 200, required: false }) ?? null), changed.push("place");
    if ("source" in body) (changes.source = text(body.source, "Source", { max: 200, required: false }) ?? null), changed.push("source");
    if ("provider" in body) (changes.provider = text(body.provider, "Clinic or doctor", { max: 200, required: false }) ?? null), changed.push("clinic");
    if ("scheduledAt" in body) {
      const at = optionalDate(body.scheduledAt, "scheduledAt");
      if (!at) throw new ValidationError("scheduledAt must be a valid date and time");
      Object.assign(changes, { scheduledAt: at, remindedAt: null, overdueAt: null, acknowledgedAt: null });
      changed.push("time");
    }
    if (changed.length === 0) throw new ValidationError("Nothing to change");
    const scopeFuture = body.scope === "future" && !!shift.seriesId;

    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.careShift.updateMany({
        where: { id: shift.id, revision: shift.revision },
        data: { ...changes, revision: { increment: 1 } },
      });
      if (result.count === 0) throw new HttpError(409, "Someone changed this task while you were looking");
      await tx.taskEvent.create({
        data: { type: "EDITED", message: `${changed.join(", ")}${scopeFuture ? " (this and later)" : ""}`, shiftId: shift.id, circleId, actorId: me },
      });
      // A moved appointment moves its open lifts by the same amount.
      if (changes.scheduledAt) {
        const delta = (changes.scheduledAt as Date).getTime() - shift.scheduledAt.getTime();
        for (const lift of shift.transports.filter((t) => t.status === "SCHEDULED")) {
          await tx.careShift.update({
            where: { id: lift.id },
            data: { scheduledAt: new Date(lift.scheduledAt.getTime() + delta), remindedAt: null, overdueAt: null, revision: { increment: 1 } },
          });
          await tx.taskEvent.create({ data: { type: "EDITED", message: "time (appointment moved)", shiftId: lift.id, circleId, actorId: me } });
        }
      }

      if (scopeFuture) {
        const zone = await circleZone(circleId);
        const seriesData: Prisma.TaskSeriesUpdateInput = { revision: { increment: 1 } };
        if (changes.title !== undefined) seriesData.title = changes.title as string;
        if (changes.notes !== undefined) seriesData.notes = changes.notes as string | null;
        if (changes.location !== undefined) seriesData.location = changes.location as string | null;
        if (changes.source !== undefined) seriesData.source = changes.source as string | null;
        if (changes.scheduledAt) seriesData.timeOfDay = localTime(changes.scheduledAt as Date, zone);
        const key = shift.seriesKey!;
        // Later occurrences nobody has touched are recreated from the new details.
        await clearFutureOccurrences(shift.seriesId!, addDays(key, 1), tx);
        const series = await tx.taskSeries.update({ where: { id: shift.seriesId! }, data: { ...seriesData, generatedUntil: key } });
        await extendSeries(series, zone, tx);
      }
      return tx.careShift.findUniqueOrThrow({ where: { id: shift.id }, include: SHIFT_INCLUDE });
    });
    res.json(updated);
  } catch (error) {
    fail(res, error, "Edit task error", "Failed to change task");
  }
});

// POST /api/circles/:circleId/shifts/:shiftId/stop-repeating
// from: "after" keeps this occurrence and ends the series; "this" cancels this one too
router.post("/:shiftId/stop-repeating", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    const me = req.userId!;
    const membership = await requireMember(me, circleId, "write");
    const shift = await loadShift(circleId, String(req.params.shiftId));
    if (!shift.seriesId || !shift.seriesKey) throw new ValidationError("This task doesn't repeat");
    const series = await prisma.taskSeries.findUniqueOrThrow({ where: { id: shift.seriesId } });
    if (membership.role !== "COORDINATOR" && series.createdById !== me) {
      throw new HttpError(403, "Only a coordinator or the person who set it up can stop it repeating");
    }
    const includeThis = req.body?.from === "this";
    const endDate = includeThis ? addDays(shift.seriesKey, -1) : shift.seriesKey;

    await prisma.$transaction(async (tx) => {
      await tx.taskSeries.update({ where: { id: series.id }, data: { endDate, revision: { increment: 1 } } });
      await clearFutureOccurrences(series.id, addDays(shift.seriesKey!, 1), tx);
      // Anything later that someone already acted on is cancelled, keeping its history.
      const later = await tx.careShift.findMany({
        where: { seriesId: series.id, seriesKey: { gt: shift.seriesKey! }, status: "SCHEDULED" },
        select: { id: true },
      });
      const ids = [...later.map((l) => l.id), ...(includeThis && shift.status === "SCHEDULED" ? [shift.id] : [])];
      if (ids.length) {
        await tx.careShift.updateMany({
          where: { id: { in: ids } },
          data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: "Stopped repeating", revision: { increment: 1 } },
        });
      }
      await tx.taskEvent.create({ data: { type: "EDITED", message: "stopped repeating", shiftId: shift.id, circleId, actorId: me } });
    });
    res.json(await loadShift(circleId, shift.id));
  } catch (error) {
    fail(res, error, "Stop repeating error", "Failed to stop the task repeating");
  }
});

// POST /api/circles/:circleId/shifts/:shiftId/transport — add a lift to an appointment
router.post("/:shiftId/transport", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    const me = req.userId!;
    await requireMember(me, circleId, "write");
    const shift = await loadShift(circleId, String(req.params.shiftId));
    if (shift.category !== "APPOINTMENT") throw new ValidationError("Only appointments can have a lift");
    if (shift.status !== "SCHEDULED") throw new HttpError(409, "This appointment is closed");
    const lift = readTransport(req.body ?? { minutesBefore: 45 })!;
    const name = lift.assigneeId && lift.assigneeId !== me ? (await helperInCircle(circleId, lift.assigneeId)).user.name : null;
    const created = await prisma.$transaction(async (tx) => {
      await tx.careShift.update({ where: { id: shift.id }, data: { needsTransport: true, revision: { increment: 1 } } });
      return createLift(tx, shift, lift, me, name);
    });
    if (created.ownership === "ASKED" && created.assigneeId) {
      notify([created.assigneeId], { ...ASKED_MESSAGE, data: { screen: "task", circleId, shiftId: created.id } });
    }
    res.status(201).json(await loadShift(circleId, created.id));
  } catch (error) {
    fail(res, error, "Add lift error", "Failed to add a lift");
  }
});

// POST /api/circles/:circleId/shifts/:shiftId/notes — add a comment to the task's history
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

// DELETE /api/circles/:circleId/shifts/:shiftId — coordinator or the person who created it.
// One occurrence of a repeating task is cancelled instead, so it isn't recreated.
router.delete("/:shiftId", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    const membership = await requireMember(req.userId!, circleId, "write");
    const shift = await loadShift(circleId, String(req.params.shiftId));
    if (membership.role !== "COORDINATOR" && shift.createdById !== req.userId) {
      throw new HttpError(403, "Only a coordinator or the person who added it can delete this task");
    }
    if (shift.seriesId) {
      await prisma.$transaction([
        prisma.careShift.update({
          where: { id: shift.id },
          data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: "Removed", revision: { increment: 1 } },
        }),
        prisma.taskEvent.create({ data: { type: "CANCELLED", message: "Removed", shiftId: shift.id, circleId, actorId: req.userId! } }),
      ]);
      return res.json({ deleted: false, cancelled: true, id: shift.id });
    }
    await prisma.careShift.delete({ where: { id: shift.id } });
    res.json({ deleted: true, id: shift.id });
  } catch (error) {
    fail(res, error, "Delete task error", "Failed to delete task");
  }
});

export default router;
