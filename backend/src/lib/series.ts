import type { Prisma, TaskSeries } from "@prisma/client";
import { prisma } from "./prisma";
import { addDays, localDate, weekday, zonedToUtc } from "./time";

/** How far ahead occurrences of a repeating task exist as real tasks. */
export const HORIZON_DAYS = 21;

type Db = Prisma.TransactionClient | typeof prisma;

export function occursOn(series: Pick<TaskSeries, "frequency" | "weekdays">, date: string) {
  return series.frequency === "DAILY" || series.weekdays.includes(weekday(date));
}

/**
 * Creates the occurrences of a repeating task up to HORIZON_DAYS ahead. Safe to run
 * any number of times: each occurrence is unique per series and local date, and a
 * cancelled or edited occurrence is never recreated.
 */
export async function extendSeries(series: TaskSeries, timeZone: string, db: Db = prisma, now = new Date()) {
  const today = localDate(now, timeZone);
  const horizon = addDays(today, HORIZON_DAYS);
  const last = series.endDate && series.endDate < horizon ? series.endDate : horizon;
  let from = series.generatedUntil ? addDays(series.generatedUntil, 1) : series.startDate;
  if (from < today) from = today;
  if (from > last) return 0;

  const rows: Prisma.CareShiftCreateManyInput[] = [];
  for (let date = from; date <= last; date = addDays(date, 1)) {
    if (!occursOn(series, date)) continue;
    rows.push({
      title: series.title,
      category: series.category,
      notes: series.notes,
      location: series.location,
      source: series.source,
      scheduledAt: zonedToUtc(date, series.timeOfDay, timeZone),
      circleId: series.circleId,
      assigneeId: series.assigneeId,
      ownership: series.ownership,
      askedAt: series.ownership === "ASKED" ? now : null,
      createdById: series.createdById,
      seriesId: series.id,
      seriesKey: date,
    });
  }
  if (rows.length) await db.careShift.createMany({ data: rows, skipDuplicates: true });
  await db.taskSeries.update({ where: { id: series.id }, data: { generatedUntil: last } });
  return rows.length;
}

/** Tops up every repeating task in a circle (or all circles). Cheap when nothing is due. */
export async function extendDueSeries(circleId?: string, now = new Date()) {
  const soon = addDays(now.toISOString().slice(0, 10), HORIZON_DAYS - 2);
  const due = await prisma.taskSeries.findMany({
    where: {
      ...(circleId ? { circleId } : {}),
      OR: [{ generatedUntil: null }, { generatedUntil: { lt: soon } }],
      AND: [{ OR: [{ endDate: null }, { endDate: { gte: now.toISOString().slice(0, 10) } }] }],
    },
    include: { circle: { select: { timezone: true } } },
    take: 200,
  });
  let created = 0;
  for (const s of due) created += await extendSeries(s, s.circle.timezone, prisma, now);
  return created;
}

/**
 * Removes future occurrences nobody has acted on, so they can be recreated from a
 * changed series. Anything completed, cancelled, or with a reported action keeps its history.
 */
export async function clearFutureOccurrences(seriesId: string, fromDate: string, db: Db = prisma) {
  const untouched = await db.careShift.findMany({
    where: {
      seriesId,
      seriesKey: { gte: fromDate },
      status: "SCHEDULED",
      acknowledgedAt: null,
      events: { none: { type: { in: ["NOTE", "ACKNOWLEDGED", "EDITED"] } } },
    },
    select: { id: true },
  });
  if (untouched.length) await db.careShift.deleteMany({ where: { id: { in: untouched.map((u) => u.id) } } });
  return untouched.length;
}
