import type { CareShift, CircleRole } from "./api";

export const firstName = (name?: string | null) => name?.trim().split(/\s+/)[0] || "Someone";

export function isOpen(s: CareShift) {
  return s.status === "SCHEDULED";
}

export const isCancelled = (s: CareShift) => s.status === "CANCELLED";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Every day at 08:00", "Mon and Thu at 18:00 until 31 Jan". */
export function repeatLine(s: CareShift) {
  const r = s.series;
  if (!r) return null;
  let days = "Every day";
  if (r.frequency === "WEEKLY") {
    const names = [...r.weekdays].sort().map((d) => DAY_NAMES[d]);
    days = names.length === 7 ? "Every day" : names.length === 1 ? `Every ${names[0]}` : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  }
  const until = r.endDate
    ? ` until ${new Date(`${r.endDate}T12:00:00`).toLocaleDateString([], { day: "numeric", month: "short" })}`
    : "";
  return `${days} at ${r.timeOfDay}${until}`;
}

/**
 * Medicine reminders keep three states apart, as the reminder never proves the medicine was taken:
 * reminder pending → reminder sent → seen → reported (given / not given).
 */
export function reminderState(s: CareShift): { label: string; tone: "quiet" | "info" | "done" | "attention" } | null {
  if (s.category !== "MEDICATION") return null;
  if (s.status === "COMPLETED") {
    return s.result === "NOT_DONE" ? { label: "Reported not given", tone: "attention" } : { label: "Reported given", tone: "done" };
  }
  if (s.status === "CANCELLED") return null;
  if (s.acknowledgedAt) return { label: "Reminder seen, not reported yet", tone: "info" };
  if (s.remindedAt) return { label: "Reminder sent", tone: "info" };
  return { label: "Reminder pending", tone: "quiet" };
}

export function isOverdue(s: CareShift, now = new Date()) {
  return isOpen(s) && new Date(s.scheduledAt) < now;
}

export const askedMe = (s: CareShift, meId?: string) => isOpen(s) && s.ownership === "ASKED" && s.assignee?.id === meId;
export const isMine = (s: CareShift, meId?: string) => isOpen(s) && s.ownership === "ACCEPTED" && s.assignee?.id === meId;
export const isUnassigned = (s: CareShift) => isOpen(s) && s.ownership === "UNASSIGNED";
export const waitingOnOther = (s: CareShift, meId?: string) =>
  isOpen(s) && s.ownership === "ASKED" && s.assignee?.id !== meId;

/** Who may tick it off: the person who has it, a coordinator, or anyone if nobody has it. */
export function canComplete(s: CareShift, meId: string | undefined, role: CircleRole | undefined) {
  if (!role || role === "VIEWER") return false;
  if (!isOpen(s)) return s.completedBy?.id === meId || role === "COORDINATOR";
  return s.assignee?.id === meId || role === "COORDINATOR" || s.ownership === "UNASSIGNED";
}

/** "2 hours ago", "yesterday", "3 days ago". */
export function ago(iso?: string | null, now = new Date()) {
  if (!iso) return "";
  const mins = Math.round((now.getTime() - new Date(iso).getTime()) / 60000);
  if (mins < 2) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

/** Plain-language status. Keeps "asked" and "accepted" clearly apart. */
export function statusLine(s: CareShift, meId?: string) {
  if (isCancelled(s)) return `Cancelled${s.cancelReason ? `: ${s.cancelReason}` : ""}`;
  if (!isOpen(s)) {
    if (s.result === "NOT_DONE") {
      const who = s.completedBy ? (s.completedBy.id === meId ? "you" : firstName(s.completedBy.name)) : "someone";
      return `Not done, reported by ${who}`;
    }
    const who = s.completedBy ? (s.completedBy.id === meId ? "you" : firstName(s.completedBy.name)) : "someone";
    return `Done by ${who}`;
  }
  if (s.ownership === "UNASSIGNED" || !s.assignee) return "Nobody has this yet";
  const name = s.assignee.id === meId ? "You" : firstName(s.assignee.name);
  if (s.ownership === "ASKED") {
    return s.assignee.id === meId ? "You were asked. Waiting for your answer" : `Asked ${name}, not accepted yet`;
  }
  return s.assignee.id === meId ? "You accepted" : `${name} accepted`;
}

/**
 * In lists, a repeating task shows only its next open occurrence (plus any overdue
 * ones), so a daily task doesn't fill the screen with three weeks of copies.
 */
export function collapseRepeats(list: CareShift[], now = new Date()) {
  const seen = new Set<string>();
  return list.filter((s) => {
    if (!s.seriesId || !isOpen(s) || isOverdue(s, now)) return true;
    if (seen.has(s.seriesId)) return false;
    seen.add(s.seriesId);
    return true;
  });
}

/** An appointment that needs a lift nobody has accepted yet. */
export function liftMissing(s: CareShift) {
  if (s.category !== "APPOINTMENT" || !isOpen(s) || !s.needsTransport) return false;
  return !(s.transports ?? []).some((t) => t.status !== "CANCELLED" && t.ownership === "ACCEPTED");
}
