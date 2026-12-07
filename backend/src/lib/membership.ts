import { prisma } from "./prisma";
import { HttpError } from "./validate";

export type Role = "COORDINATOR" | "MEMBER" | "VIEWER";

/**
 * Loads the caller's membership of a circle and checks what they may do.
 * - "read": any member
 * - "write": coordinators and helpers (not view-only)
 * - "coordinator": coordinators only
 * Non-members get 404 so the API never confirms a circle they can't see exists.
 */
export async function requireMember(userId: string, circleId: string, need: "read" | "write" | "coordinator" = "read") {
  const membership = await prisma.circleMember.findUnique({
    where: { userId_circleId: { userId, circleId } },
  });
  if (!membership) throw new HttpError(404, "Care circle not found");
  if (need === "write" && membership.role === "VIEWER") {
    throw new HttpError(403, "View-only members can't make changes");
  }
  if (need === "coordinator" && membership.role !== "COORDINATOR") {
    throw new HttpError(403, "Only a coordinator can do this");
  }
  return membership;
}
