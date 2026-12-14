import { prisma } from "./prisma";
import { coordinatorsOf, notify, sendHeldNotifications } from "./push";
import { extendDueSeries } from "./series";
import { reportError } from "./monitoring";
import { config } from "../config";
import { forgetOldKeys } from "../middleware/idempotency";

/**
 * Background work, run every 30 seconds inside the API process:
 *   - top up repeating tasks a few weeks ahead
 *   - return asked tasks to "nobody yet" when their answer-by time passes
 *   - remind the person who has a task when it's due, then flag it an hour after if still open
 *
 * Each step claims a row with a conditional update before notifying, so a restart or a
 * second instance can never send the same reminder twice. Lock-screen text stays generic.
 */
export const OVERDUE_AFTER_MS = 60 * 60 * 1000;
const DUE_WINDOW_MS = 3 * 60 * 60 * 1000; // after downtime, don't remind about things long past
const OVERDUE_WINDOW_MS = 24 * 60 * 60 * 1000;

const first = (name?: string | null) => name?.trim().split(/\s+/)[0] ?? "Someone";

export async function expireDeadlines(now = new Date()) {
  const expired = await prisma.careShift.findMany({
    where: { status: "SCHEDULED", ownership: "ASKED", respondBy: { lt: now } },
    include: { assignee: { select: { name: true } } },
    take: 200,
  });
  for (const t of expired) {
    const claimed = await prisma.careShift.updateMany({
      where: { id: t.id, revision: t.revision, ownership: "ASKED" },
      data: { ownership: "UNASSIGNED", assigneeId: null, askedAt: null, respondBy: null, revision: { increment: 1 } },
    });
    if (claimed.count === 0) continue;
    await prisma.taskEvent.create({
      // Recorded against the person who was asked, so history reads "Thandi didn't answer in time".
      data: { type: "EXPIRED", message: first(t.assignee?.name), shiftId: t.id, circleId: t.circleId, actorId: t.assigneeId! },
    });
    notify(await coordinatorsOf(t.circleId, t.createdById), {
      title: "A task needs someone",
      body: "Nobody answered in time. Open CareConnect to ask someone else.",
      data: { screen: "task", circleId: t.circleId, shiftId: t.id },
    });
  }
  return expired.length;
}

export async function sendDueReminders(now = new Date()) {
  const due = await prisma.careShift.findMany({
    where: {
      status: "SCHEDULED",
      remindedAt: null,
      assigneeId: { not: null },
      scheduledAt: { lte: now, gt: new Date(now.getTime() - DUE_WINDOW_MS) },
    },
    take: 200,
  });
  let sent = 0;
  for (const t of due) {
    const claimed = await prisma.careShift.updateMany({ where: { id: t.id, remindedAt: null }, data: { remindedAt: now } });
    if (claimed.count === 0) continue;
    await prisma.taskEvent.create({ data: { type: "REMINDER_SENT", shiftId: t.id, circleId: t.circleId, actorId: t.assigneeId! } });
    notify([t.assigneeId!], {
      title: "You have a CareConnect reminder",
      body: "Something is due now. Open CareConnect to see it.",
      kind: "reminder",
      data: { screen: "task", circleId: t.circleId, shiftId: t.id },
    });
    sent++;
  }
  return sent;
}

export async function flagOverdue(now = new Date()) {
  const late = await prisma.careShift.findMany({
    where: {
      status: "SCHEDULED",
      overdueAt: null,
      scheduledAt: { lte: new Date(now.getTime() - OVERDUE_AFTER_MS), gt: new Date(now.getTime() - OVERDUE_WINDOW_MS) },
    },
    take: 200,
  });
  for (const t of late) {
    const claimed = await prisma.careShift.updateMany({ where: { id: t.id, overdueAt: null }, data: { overdueAt: now } });
    if (claimed.count === 0) continue;
    const who = new Set(await coordinatorsOf(t.circleId, t.assigneeId));
    const actorId = t.assigneeId ?? t.createdById ?? [...who][0];
    if (actorId) await prisma.taskEvent.create({ data: { type: "OVERDUE_ALERT", shiftId: t.id, circleId: t.circleId, actorId } });
    notify([...who], {
      title: "Something is overdue",
      body: "No completion has been recorded yet. Open CareConnect to check.",
      data: { screen: "task", circleId: t.circleId, shiftId: t.id },
    });
  }
  return late.length;
}

export async function runJobsOnce(now = new Date()) {
  const series = await extendDueSeries(undefined, now);
  const expired = await expireDeadlines(now);
  const reminded = await sendDueReminders(now);
  const overdue = await flagOverdue(now);
  const held = await sendHeldNotifications(now);
  // Tidy-up, at most once every few minutes is plenty.
  if (now.getMinutes() % 10 === 0) await forgetOldKeys(now);
  return { series, expired, reminded, overdue, held };
}

let running = false;
export function startJobs() {
  if (config.env === "test") return;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runJobsOnce();
    } catch (error) {
      reportError(error, "Background jobs");
    } finally {
      running = false;
    }
  };
  setInterval(tick, 30_000).unref();
  setTimeout(tick, 5_000).unref();
}
