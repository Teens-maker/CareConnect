import { prisma } from "./prisma";
import { config } from "../config";
import { reportError } from "./monitoring";

type Message = {
  title: string;
  body: string;
  // Where a tap should open, e.g. { screen: "task", circleId, shiftId }
  data?: Record<string, string>;
  urgent?: boolean;
};

const EXPO_PUSH_URL = process.env.EXPO_PUSH_URL || "https://exp.host/--/api/v2/push/send";

/**
 * Sends a push notification to every phone of the given people, through Expo's push service.
 * Lock-screen text stays generic: no names of conditions, medicines or tasks.
 * Never throws and never delays the request that triggered it.
 */
export function notify(userIds: string[], message: Message) {
  if (!config.pushEnabled || userIds.length === 0) return;
  void send([...new Set(userIds)], message).catch((err) => reportError(err, "Push send"));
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
