import { prisma } from "./prisma";
import { config } from "../config";
import { reportError } from "./monitoring";
import { localDate, localTime, addDays, zonedToUtc } from "./time";

/** asked = someone asked you to help · reminder = something you have is due · update = changes in the circle · urgent = "I need help" */
export type NotifyKind = "asked" | "reminder" | "update" | "urgent";

type Message = {
  title: string;
  body: string;
  // Where a tap should open, e.g. { screen: "task", circleId, shiftId }
  data?: Record<string, string>;
  urgent?: boolean;
  kind?: NotifyKind;
};

type Prefs = {
  timezone: string;
  quietStart: string | null;
  quietEnd: string | null;
  notifyAsked: boolean;
  notifyReminders: boolean;
  notifyUpdates: boolean;
};

/**
 * What to do with one notification for one person: send it now, skip it (they turned
 * that kind off), or hold it until their quiet hours end. Urgent help always goes now.
 */
export function deliveryPlan(prefs: Prefs, kind: NotifyKind, now = new Date()): "send" | "skip" | Date {
  if (kind === "urgent") return "send";
  if (kind === "asked" && !prefs.notifyAsked) return "skip";
  if (kind === "reminder" && !prefs.notifyReminders) return "skip";
  if (kind === "update" && !prefs.notifyUpdates) return "skip";
  const { quietStart: start, quietEnd: end, timezone } = prefs;
  if (!start || !end || start === end) return "send";
  const t = localTime(now, timezone);
  const quiet = start < end ? t >= start && t < end : t >= start || t < end;
  if (!quiet) return "send";
  let until = zonedToUtc(localDate(now, timezone), end, timezone);
  if (until <= now) until = zonedToUtc(addDays(localDate(now, timezone), 1), end, timezone);
  return until;
}

const EXPO_PUSH_URL = process.env.EXPO_PUSH_URL || "https://exp.host/--/api/v2/push/send";

/**
 * Sends a push notification to every phone of the given people, through Expo's push service.
 * Lock-screen text stays generic: no names of conditions, medicines or tasks.
 * Never throws and never delays the request that triggered it.
 */
export function notify(userIds: string[], message: Message) {
  if (!config.pushEnabled || userIds.length === 0) return;
  void route([...new Set(userIds)], message).catch((err) => reportError(err, "Push send"));
}

/** Applies each person's choices and quiet hours, then sends or holds. */
async function route(userIds: string[], message: Message) {
  const kind: NotifyKind = message.urgent ? "urgent" : message.kind ?? "update";
  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, timezone: true, quietStart: true, quietEnd: true, notifyAsked: true, notifyReminders: true, notifyUpdates: true },
  });
  const now: string[] = [];
  for (const u of users) {
    const plan = deliveryPlan(u, kind);
    if (plan === "send") now.push(u.id);
    else if (plan instanceof Date) {
      await prisma.notificationJob.create({
        data: { userId: u.id, kind, title: message.title, body: message.body, data: message.data ?? {}, urgent: false, sendAfter: plan },
      });
    }
  }
  if (now.length) await send(now, message);
}

/** Sends notifications that were held for quiet hours. Run by the background worker. */
export async function sendHeldNotifications(at = new Date()) {
  if (!config.pushEnabled) return 0;
  const due = await prisma.notificationJob.findMany({ where: { sentAt: null, sendAfter: { lte: at } }, take: 200 });
  for (const job of due) {
    const claimed = await prisma.notificationJob.updateMany({ where: { id: job.id, sentAt: null }, data: { sentAt: at } });
    if (claimed.count === 0) continue;
    await send([job.userId], { title: job.title, body: job.body, data: (job.data ?? {}) as Record<string, string> });
  }
  return due.length;
}

async function send(userIds: string[], message: Message) {
  const tokens = await prisma.pushToken.findMany({ where: { userId: { in: userIds } } });
  if (tokens.length === 0) return;

  for (let i = 0; i < tokens.length; i += 100) {
    const batch = tokens.slice(i, i + 100);
    const res = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(
        batch.map((t) => ({
          to: t.token,
          title: message.title,
          body: message.body,
          data: message.data ?? {},
          sound: "default",
          priority: message.urgent ? "high" : "default",
          channelId: message.urgent ? "urgent" : "default",
        }))
      ),
    });
    if (!res.ok) throw new Error(`Expo push returned ${res.status}`);
    const json = (await res.json()) as { data?: { status: string; details?: { error?: string } }[] };

    // Forget tokens for phones that uninstalled the app or turned notifications off.
    const dead = (json.data ?? [])
      .map((ticket, idx) => (ticket.details?.error === "DeviceNotRegistered" ? batch[idx]?.token : null))
      .filter((t): t is string => !!t);
    if (dead.length) await prisma.pushToken.deleteMany({ where: { token: { in: dead } } });
  }
}

/** Everyone in a circle who should hear about a coordination problem. */
export async function coordinatorsOf(circleId: string, alsoUserId?: string | null) {
  const members = await prisma.circleMember.findMany({ where: { circleId, role: "COORDINATOR" }, select: { userId: true } });
  return [...members.map((m) => m.userId), ...(alsoUserId ? [alsoUserId] : [])];
}
