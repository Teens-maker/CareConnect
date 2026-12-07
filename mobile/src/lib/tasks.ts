import type { CareShift, CircleRole } from "./api";

export const firstName = (name?: string | null) => name?.trim().split(/\s+/)[0] || "Someone";

export function isOpen(s: CareShift) {
  return s.status !== "COMPLETED";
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
  if (!isOpen(s)) {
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
