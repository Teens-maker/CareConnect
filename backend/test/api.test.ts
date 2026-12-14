/**
 * End-to-end API tests. They run the real app against a real PostgreSQL database.
 *
 *   DATABASE_URL=postgresql://…/careconnect_test npx prisma migrate deploy
 *   DATABASE_URL=postgresql://…/careconnect_test npm test
 *
 * WARNING: the tests empty every table first. Never point them at a database with real data.
 */
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

process.env.NODE_ENV = "test";
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

let base = "";
let server: Server;
let prisma: typeof import("../src/lib/prisma").prisma;

type Res = { status: number; body: any };

async function call(method: string, path: string, body?: unknown, token?: string, raw?: string): Promise<Res> {
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

async function register(name: string, email: string, phone?: string) {
  const r = await call("POST", "/api/auth/register", { name, email, password: "password1", phone });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return { token: r.body.token as string, id: r.body.user.id as string };
}

before(async () => {
  ({ prisma } = await import("../src/lib/prisma"));
  const url = process.env.DATABASE_URL ?? "";
  assert.ok(/test/i.test(url), "Refusing to run: DATABASE_URL must point at a test database (its name must contain 'test')");
  await prisma.$executeRawUnsafe(
    'TRUNCATE "IdempotencyKey","DocumentVersion","Document","ConsentRecord","NotificationJob","ShoppingItem","TaskSeries","PushToken","PasswordReset","TaskEvent","HandoffNote","EmergencyContact","CircleInvite","CareShift","CircleMember","CareCircle","User" CASCADE'
  );
  const { createApp } = await import("../src/app");
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server?.close();
  await prisma?.$disconnect();
});

describe("CareConnect API", () => {
  let A: { token: string; id: string };
  let S: { token: string; id: string };
  let L: { token: string; id: string };
  let circleId = "";

  it("signs up with a normalised phone number", async () => {
    const r = await call("POST", "/api/auth/register", {
      name: "Aaron Matsemela",
      email: "aaron@test.co",
      password: "password1",
      phone: "082 123 4567",
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.user.phone, "+27821234567");
    A = { token: r.body.token, id: r.body.user.id };
    S = await register("Sipho Mthembu", "sipho@test.co", "0831112222");
    L = await register("Lerato Mokoena", "lerato@test.co");
  });

  it("rejects weak passwords, bad emails and broken JSON", async () => {
    assert.equal((await call("POST", "/api/auth/register", { name: "X", email: "bad", password: "password1" })).status, 400);
    assert.equal((await call("POST", "/api/auth/register", { name: "X", email: "x@test.co", password: "short" })).status, 400);
    assert.equal((await call("POST", "/api/auth/login", undefined, undefined, '{"email":')).status, 400);
    assert.equal((await call("POST", "/api/auth/login", { email: "aaron@test.co", password: "wrong-pass" })).status, 401);
  });

  it("creates a circle and joins people with single-use invites", async () => {
    const c = await call("POST", "/api/circles", { name: "Family", careRecipientName: "Gogo Nomsa" }, A.token);
    assert.equal(c.status, 201);
    assert.equal(c.body.inviteCode.length, 8);
    circleId = c.body.id;

    const inv = await call("POST", `/api/circles/${circleId}/invites`, { phone: "0831112222", role: "MEMBER" }, A.token);
    assert.equal(inv.status, 201);
    const typed = inv.body.code.slice(0, 4).toLowerCase() + " " + inv.body.code.slice(4);
    assert.equal((await call("POST", "/api/circles/join", { inviteCode: typed }, S.token)).status, 201);
    assert.equal((await call("POST", "/api/circles/join", { inviteCode: inv.body.code }, L.token)).status, 410, "used code");

    const inv2 = await call("POST", `/api/circles/${circleId}/invites`, { phone: "0831113333", role: "VIEWER" }, A.token);
    assert.equal((await call("POST", "/api/circles/join", { inviteCode: inv2.body.code }, L.token)).status, 201);

    const today = await call("GET", `/api/circles/${circleId}/today`, undefined, L.token);
    assert.equal(today.body.currentUserRole, "VIEWER");
  });

  it("keeps circles private", async () => {
    const O = await register("Out Sider", "outsider@test.co");
    assert.equal((await call("GET", `/api/circles/${circleId}/today`, undefined, O.token)).status, 404);
    assert.equal((await call("GET", `/api/circles/${circleId}/today`, undefined, "not-a-token")).status, 401);
    assert.equal((await call("POST", `/api/circles/${circleId}/shifts`, { title: "x", scheduledAt: "2026-12-10T10:00:00Z" }, L.token)).status, 403);
  });

  it("runs the ask, decline, ask again, accept flow with history", async () => {
    const t = await call(
      "POST",
      `/api/circles/${circleId}/shifts`,
      { title: "Lift to clinic", category: "APPOINTMENT", scheduledAt: "2026-12-09T06:20:00Z", assigneeId: S.id, location: "Clinic" },
      A.token
    );
    assert.equal(t.body.ownership, "ASKED");
    const path = `/api/circles/${circleId}/shifts/${t.body.id}`;

    assert.equal((await call("POST", `${path}/actions`, { action: "accept" }, A.token)).status, 409, "only the asked person accepts");
    assert.equal((await call("POST", `${path}/actions`, { action: "decline" }, S.token)).status, 400, "reason required");
    const d = await call("POST", `${path}/actions`, { action: "decline", reason: "Working" }, S.token);
    assert.equal(d.body.ownership, "UNASSIGNED");

    const again = await call("POST", `${path}/actions`, { action: "ask", assigneeId: S.id }, A.token);
    assert.equal(again.body.ownership, "ASKED");
    const ok = await call("POST", `${path}/actions`, { action: "accept", expectedRevision: again.body.revision }, S.token);
    assert.equal(ok.body.ownership, "ACCEPTED");
    const stale = await call("POST", `${path}/actions`, { action: "accept", expectedRevision: 0 }, S.token);
    assert.equal(stale.status, 409);
    assert.ok(stale.body.current, "a conflict returns the current task");

    await call("POST", `${path}/notes`, { message: "I can do the trip home" }, S.token);
    const detail = await call("GET", path, undefined, L.token);
    assert.deepEqual(
      detail.body.events.map((e: any) => e.type).reverse(),
      ["CREATED", "ASKED", "DECLINED", "ASKED", "ACCEPTED", "NOTE"]
    );
  });

  it("gives an open task to exactly one person when many tap at once", async () => {
    const t = await call("POST", `/api/circles/${circleId}/shifts`, { title: "Groceries", scheduledAt: "2026-12-10T10:00:00Z", assigneeId: null }, A.token);
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        call("POST", `/api/circles/${circleId}/shifts/${t.body.id}/actions`, { action: "claim" }, i % 2 ? A.token : S.token)
      )
    );
    assert.equal(results.filter((r) => r.status === 200).length, 1);
    assert.ok(results.every((r) => r.status === 200 || r.status === 409));
  });

  it("marks done once, and undoes", async () => {
    const t = await call("POST", `/api/circles/${circleId}/shifts`, { title: "Pills", scheduledAt: "2026-12-10T10:00:00Z" }, A.token);
    const path = `/api/circles/${circleId}/shifts/${t.body.id}`;
    assert.equal((await call("POST", `${path}/actions`, { action: "complete" }, S.token)).status, 403, "not theirs");
    const results = await Promise.all(Array.from({ length: 10 }, () => call("POST", `${path}/actions`, { action: "complete" }, A.token)));
    assert.equal(results.filter((r) => r.status === 200).length, 1);
    const undo = await call("POST", `${path}/actions`, { action: "reopen" }, A.token);
    assert.equal(undo.body.status, "SCHEDULED");
  });

  it("validates input", async () => {
    const p = `/api/circles/${circleId}/shifts`;
    assert.equal((await call("POST", p, { title: "x".repeat(121), scheduledAt: "2026-12-10T10:00:00Z" }, A.token)).status, 400);
    assert.equal((await call("POST", p, { title: "ok", scheduledAt: "not a date" }, A.token)).status, 400);
    assert.equal((await call("POST", p, { title: { $gt: "" }, scheduledAt: "2026-12-10T10:00:00Z" }, A.token)).status, 400);
    assert.equal((await call("POST", p, undefined, A.token, JSON.stringify({ title: "x".repeat(200_000) }))).status, 413);
    const odd = await call("POST", p, { title: "Robert'); DROP TABLE \"CareShift\";-- 🙂", scheduledAt: "2026-12-10T10:00:00Z" }, A.token);
    assert.equal(odd.status, 201);
  });

  it("manages contacts, the person's preferences and help requests", async () => {
    const c = await call("POST", `/api/circles/${circleId}/contacts`, { name: "Ambulance", phone: "10177" }, S.token);
    assert.equal(c.status, 201);
    assert.equal((await call("POST", `/api/circles/${circleId}/contacts/${c.body.id}/checked`, undefined, S.token)).status, 200);
    assert.equal((await call("PUT", `/api/circles/${circleId}/recipient`, { recipientPreferences: "Mornings" }, S.token)).status, 403);
    assert.equal((await call("PUT", `/api/circles/${circleId}/recipient`, { recipientPreferences: "Mornings" }, A.token)).status, 200);
    const home = { homeAddress: "12 Ndlovu Street, Mdantsane", homeDirections: "Blue gate. Key with Mrs Dube next door." };
    assert.equal((await call("PUT", `/api/circles/${circleId}/recipient`, home, S.token)).status, 403);
    assert.equal((await call("PUT", `/api/circles/${circleId}/recipient`, { homeAddress: "x".repeat(201) }, A.token)).status, 400);
    assert.equal((await call("PUT", `/api/circles/${circleId}/recipient`, home, A.token)).status, 200);
    const seen = await call("GET", `/api/circles/${circleId}/today`, undefined, L.token);
    assert.equal(seen.body.circle.homeAddress, home.homeAddress, "everyone in the circle, even view-only, sees the address");
    assert.equal(seen.body.circle.homeDirections, home.homeDirections);
    const help = await call("POST", `/api/circles/${circleId}/help`, {}, L.token);
    assert.equal(help.body.mood, "NEEDS_ATTENTION");
  });

  it("saves and removes push tokens", async () => {
    assert.equal((await call("POST", "/api/me/push-tokens", { token: "not-a-token" }, S.token)).status, 400);
    assert.equal((await call("POST", "/api/me/push-tokens", { token: "ExponentPushToken[abc123]", platform: "android" }, S.token)).status, 201);
    assert.equal(await prisma.pushToken.count({ where: { userId: S.id } }), 1);
    assert.equal((await call("DELETE", "/api/me/push-tokens", { token: "ExponentPushToken[abc123]" }, S.token)).status, 200);
  });

  it("resets a forgotten password with an emailed code", async () => {
    const logged: string[] = [];
    const original = console.log;
    console.log = (...args: unknown[]) => logged.push(args.join(" "));
    try {
      const r = await call("POST", "/api/auth/forgot-password", { email: "sipho@test.co" });
      assert.equal(r.status, 200);
      const unknown = await call("POST", "/api/auth/forgot-password", { email: "nobody@test.co" });
      assert.equal(unknown.body.message, r.body.message, "same answer for unknown emails");
    } finally {
      console.log = original;
    }
    const code = logged.join("\n").match(/code to reset your CareConnect password is (\d{6})/)?.[1];
    assert.ok(code, "the code was 'emailed'");

    const wrong = await call("POST", "/api/auth/reset-password", { email: "sipho@test.co", code: "000000", password: "newpassword1" });
    assert.equal(wrong.status, 400);
    const ok = await call("POST", "/api/auth/reset-password", { email: "sipho@test.co", code, password: "newpassword1" });
    assert.equal(ok.status, 200);
    assert.equal((await call("GET", "/api/me", undefined, S.token)).status, 401, "old sessions end");
    assert.equal((await call("POST", "/api/auth/reset-password", { email: "sipho@test.co", code, password: "another1234" })).status, 400, "codes work once");
    S = { ...S, token: ok.body.token };
    assert.equal((await call("GET", "/api/me", undefined, S.token)).status, 200);
  });

  it("signs out every device", async () => {
    const second = await call("POST", "/api/auth/login", { email: "aaron@test.co", password: "password1" });
    assert.equal((await call("POST", "/api/me/sign-out-everywhere", undefined, A.token)).status, 200);
    assert.equal((await call("GET", "/api/me", undefined, second.body.token)).status, 401);
    const fresh = await call("POST", "/api/auth/login", { email: "aaron@test.co", password: "password1" });
    A = { ...A, token: fresh.body.token };
  });

  it("deletes an account, handing coordination on and freeing its tasks", async () => {
    assert.equal((await call("DELETE", "/api/me", { password: "wrong-pass" }, A.token)).status, 403);
    const solo = await call("POST", "/api/circles", { name: "Solo", careRecipientName: "Malume" }, A.token);
    const r = await call("DELETE", "/api/me", { password: "password1" }, A.token);
    assert.equal(r.status, 200);

    assert.equal(await prisma.user.count({ where: { id: A.id } }), 0);
    assert.equal(await prisma.careCircle.count({ where: { id: solo.body.id } }), 0, "a circle with nobody left is deleted");
    const members = await prisma.circleMember.findMany({ where: { circleId } });
    assert.ok(members.some((m) => m.userId === S.id && m.role === "COORDINATOR"), "a helper becomes coordinator");
    const theirOpen = await prisma.careShift.count({ where: { circleId, assigneeId: A.id, status: "SCHEDULED" } });
    assert.equal(theirOpen, 0);
    assert.equal((await call("GET", "/api/me", undefined, A.token)).status, 401);
  });

  it("serves the privacy, account deletion and invite pages: privacy, account deletion and invite links", async () => {
    for (const path of ["/privacy", "/delete-account", "/join/ab-cd2345"]) {
      const res = await fetch(`${base}${path}`);
      assert.equal(res.status, 200, path);
      assert.match(res.headers.get("content-type") ?? "", /text\/html/);
    }
    const join = await (await fetch(`${base}/join/ab-cd2345<script>`)).text();
    assert.match(join, /careconnect:\/\/join\?code=ABCD2345SCRI/, "the code is cleaned before it goes in the page");
    assert.doesNotMatch(join, /<script>/);
  });
});

describe("Repeating tasks, reminders and the task lifecycle", () => {
  let C: { token: string; id: string };
  let H: { token: string; id: string };
  let circleId = "";
  const shifts = (path = "") => `/api/circles/${circleId}/shifts${path}`;
  const act = (id: string, body: object, token = H.token) => call("POST", shifts(`/${id}/actions`), body, token);
  const inMinutes = (m: number) => new Date(Date.now() + m * 60_000);

  before(async () => {
    C = await register("Nandi Coordinator", "nandi@test.co.za");
    H = await register("Hlubi Helper", "hlubi@test.co.za");
    const created = await call("POST", "/api/circles", { name: "Gogo's circle", careRecipientName: "Gogo Zodwa" }, C.token);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    circleId = created.body.id;
    const joined = await call("POST", "/api/circles/join", { inviteCode: created.body.inviteCode }, H.token);
    assert.equal(joined.status, 201, JSON.stringify(joined.body));
  });

  it("converts local times in the circle's time zone, daylight saving included", async () => {
    const { zonedToUtc, localDate, localTime } = await import("../src/lib/time");
    assert.equal(zonedToUtc("2026-12-14", "08:00", "Africa/Johannesburg").toISOString(), "2026-12-14T06:00:00.000Z");
    assert.equal(zonedToUtc("2026-07-01", "08:00", "Europe/London").toISOString(), "2026-07-01T07:00:00.000Z");
    assert.equal(zonedToUtc("2026-01-15", "08:00", "Europe/London").toISOString(), "2026-01-15T08:00:00.000Z");
    const t = new Date("2026-12-14T22:30:00Z");
    assert.equal(localDate(t, "Africa/Johannesburg"), "2026-12-15");
    assert.equal(localTime(t, "Africa/Johannesburg"), "00:30");
  });

  it("creates a daily repeat a few weeks ahead, asked of a helper, who accepts every repeat at once", async () => {
    const r = await call(
      "POST",
      shifts(),
      { title: "Morning tablets", category: "MEDICATION", scheduledAt: inMinutes(60).toISOString(), assigneeId: H.id, repeat: { frequency: "DAILY" }, source: "Clinic card, 2 Dec" },
      C.token
    );
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.ownership, "ASKED");
    assert.equal(r.body.source, "Clinic card, 2 Dec");
    const seriesId = r.body.seriesId as string;
    const count = await prisma.careShift.count({ where: { seriesId } });
    assert.ok(count >= 21 && count <= 23, `expected about three weeks of occurrences, got ${count}`);

    const accepted = await act(r.body.id, { action: "accept", scope: "series" });
    assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
    assert.equal(await prisma.careShift.count({ where: { seriesId, ownership: "ASKED" } }), 0);
    assert.equal((await prisma.taskSeries.findUniqueOrThrow({ where: { id: seriesId } })).ownership, "ACCEPTED");
  });

  it("only creates weekly repeats on the chosen days, and rejects a weekly repeat with no days", async () => {
    const bad = await call("POST", shifts(), { title: "Visit", scheduledAt: inMinutes(60).toISOString(), repeat: { frequency: "WEEKLY", weekdays: [] } }, C.token);
    assert.equal(bad.status, 400);
    const r = await call("POST", shifts(), { title: "Visit", scheduledAt: inMinutes(60).toISOString(), repeat: { frequency: "WEEKLY", weekdays: [1, 4] } }, C.token);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const { weekday } = await import("../src/lib/time");
    const all = await prisma.careShift.findMany({ where: { seriesId: r.body.seriesId } });
    assert.ok(all.length >= 5);
    assert.ok(all.every((o) => [1, 4].includes(weekday(o.seriesKey!))), "every occurrence falls on Monday or Thursday");
  });

  it("edits one occurrence or this-and-later, keeps cancelled occurrences cancelled, and stops repeating", async () => {
    const { localTime } = await import("../src/lib/time");
    const r = await call("POST", shifts(), { title: "Evening check", scheduledAt: inMinutes(120).toISOString(), repeat: { frequency: "DAILY" } }, C.token);
    const seriesId = r.body.seriesId as string;
    const list = () => prisma.careShift.findMany({ where: { seriesId }, orderBy: { scheduledAt: "asc" } });
    let all = await list();
    const firstTime = localTime(all[0].scheduledAt, "Africa/Johannesburg");

    // Just this one: the others keep their time.
    const one = all[1];
    const at = new Date(one.scheduledAt.getTime() + 30 * 60_000);
    assert.equal((await call("PATCH", shifts(`/${one.id}`), { scheduledAt: at.toISOString() }, C.token)).status, 200);
    all = await list();
    assert.equal(localTime(all[2].scheduledAt, "Africa/Johannesburg"), firstTime);

    // This and later: a new title and time from the 4th onwards, earlier ones untouched.
    const fourth = all[3];
    const newAt = new Date(fourth.scheduledAt);
    newAt.setUTCHours(7, 30, 0, 0); // 09:30 in Johannesburg
    const edit = await call("PATCH", shifts(`/${fourth.id}`), { title: "Evening check-in", scheduledAt: newAt.toISOString(), scope: "future" }, C.token);
    assert.equal(edit.status, 200, JSON.stringify(edit.body));
    assert.equal(edit.body.id, fourth.id, "the occurrence being edited keeps its id");
    all = await list();
    assert.equal(all[0].title, "Evening check");
    assert.equal(all[5].title, "Evening check-in");
    assert.equal(localTime(all[5].scheduledAt, "Africa/Johannesburg"), "09:30");

    // Removing one occurrence cancels it, and the worker never recreates it.
    const gone = all[6];
    const del = await call("DELETE", shifts(`/${gone.id}`), undefined, C.token);
    assert.equal(del.body.cancelled, true);
    const { runJobsOnce } = await import("../src/lib/jobs");
    await prisma.taskSeries.update({ where: { id: seriesId }, data: { generatedUntil: null } });
    await runJobsOnce();
    const sameDay = await prisma.careShift.findMany({ where: { seriesId, seriesKey: gone.seriesKey } });
    assert.equal(sameDay.length, 1);
    assert.equal(sameDay[0].status, "CANCELLED");

    // A helper can't stop it; the coordinator can, keeping the chosen occurrence.
    const stopAt = all[8];
    assert.equal((await call("POST", shifts(`/${stopAt.id}/stop-repeating`), { from: "after" }, H.token)).status, 403);
    assert.equal((await call("POST", shifts(`/${stopAt.id}/stop-repeating`), { from: "after" }, C.token)).status, 200);
    const later = await prisma.careShift.count({ where: { seriesId, seriesKey: { gt: stopAt.seriesKey! }, status: "SCHEDULED" } });
    assert.equal(later, 0);
    assert.equal((await prisma.careShift.findUniqueOrThrow({ where: { id: stopAt.id } })).status, "SCHEDULED");
  });

  it("returns an asked task to nobody when the answer-by time passes", async () => {
    const past = await call("POST", shifts(), { title: "Lift to clinic", scheduledAt: inMinutes(600).toISOString(), assigneeId: H.id, respondBy: inMinutes(-1).toISOString() }, C.token);
    assert.equal(past.status, 400, "an answer-by time in the past is refused");
    const r = await call("POST", shifts(), { title: "Lift to clinic", scheduledAt: inMinutes(600).toISOString(), assigneeId: H.id, respondBy: inMinutes(1).toISOString() }, C.token);
    assert.equal(r.status, 201);
    const { runJobsOnce } = await import("../src/lib/jobs");
    await runJobsOnce(inMinutes(2));
    const t = await prisma.careShift.findUniqueOrThrow({ where: { id: r.body.id } });
    assert.equal(t.ownership, "UNASSIGNED");
    assert.equal(t.assigneeId, null);
    assert.equal(await prisma.taskEvent.count({ where: { shiftId: t.id, type: "EXPIRED" } }), 1);
  });

  it("sends the due reminder once, flags overdue once, and keeps 'seen' separate from 'done'", async () => {
    const r = await call("POST", shifts(), { title: "Lunch tablets", category: "MEDICATION", scheduledAt: inMinutes(-1).toISOString(), assigneeId: H.id }, C.token);
    await act(r.body.id, { action: "accept" });
    const { runJobsOnce } = await import("../src/lib/jobs");
    await runJobsOnce();
    await runJobsOnce();
    const count = (type: string) => prisma.taskEvent.count({ where: { shiftId: r.body.id, type } });
    assert.equal(await count("REMINDER_SENT"), 1, "exactly one reminder");
    await runJobsOnce(inMinutes(62));
    await runJobsOnce(inMinutes(63));
    assert.equal(await count("OVERDUE_ALERT"), 1, "exactly one overdue alert");

    assert.equal((await act(r.body.id, { action: "acknowledge" }, C.token)).status, 409, "only the person reminded can mark it seen");
    const seen = await act(r.body.id, { action: "acknowledge" });
    assert.equal(seen.status, 200);
    assert.ok(seen.body.acknowledgedAt);
    assert.equal(seen.body.status, "SCHEDULED", "seen is not done");
    assert.equal((await act(r.body.id, { action: "acknowledge" })).status, 409);
  });

  it("records outcomes, appends corrections, and cancels with a reason", async () => {
    const r = await call("POST", shifts(), { title: "Night tablets", category: "MEDICATION", scheduledAt: inMinutes(30).toISOString(), assigneeId: H.id }, C.token);
    await act(r.body.id, { action: "accept" });
    assert.equal((await act(r.body.id, { action: "complete", result: "NOT_DONE" })).status, 400, "not done needs a reason");
    const done = await act(r.body.id, { action: "complete", result: "NOT_DONE", outcome: "Gogo was asleep; will ask the clinic" });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.result, "NOT_DONE");
    const fix = await act(r.body.id, { action: "amend", note: "Given at 21:40 after she woke" });
    assert.equal(fix.status, 200);
    assert.equal(fix.body.outcome, "Gogo was asleep; will ask the clinic", "the original record stays");
    assert.equal(await prisma.taskEvent.count({ where: { shiftId: r.body.id, type: "AMENDED" } }), 1);

    const t = await call("POST", shifts(), { title: "Buy bread", scheduledAt: inMinutes(90).toISOString(), assigneeId: null }, C.token);
    assert.equal((await act(t.body.id, { action: "cancel", reason: "Not needed" })).status, 403, "a helper who didn't add it can't cancel");
    assert.equal((await act(t.body.id, { action: "cancel" }, C.token)).status, 400, "a reason is required");
    const cancelled = await act(t.body.id, { action: "cancel", reason: "Thandi already bought some" }, C.token);
    assert.equal(cancelled.body.status, "CANCELLED");
    assert.equal((await act(t.body.id, { action: "claim" })).status, 409, "a cancelled task can't be taken");
    assert.equal((await act(t.body.id, { action: "reopen" }, C.token)).body.status, "SCHEDULED");
  });
});

describe("Appointments with lifts, and the shopping list", () => {
  let C: { token: string; id: string };
  let H: { token: string; id: string };
  let circleId = "";
  const shifts = (path = "") => `/api/circles/${circleId}/shifts${path}`;
  const shop = (path = "") => `/api/circles/${circleId}/shopping${path}`;
  const inHours = (h: number) => new Date(Date.now() + h * 3600_000);

  before(async () => {
    C = await register("Zanele Coordinator", "zanele@test.co.za");
    H = await register("Bongani Helper", "bongani@test.co.za");
    const created = await call("POST", "/api/circles", { name: "Mkhulu's circle", careRecipientName: "Mkhulu Sipho" }, C.token);
    circleId = created.body.id;
    await call("POST", "/api/circles/join", { inviteCode: created.body.inviteCode }, H.token);
  });

  it("creates an appointment with a lift, moves the lift with it, and cancels the lift with it", async () => {
    const bad = await call("POST", shifts(), { title: "Eye clinic", category: "APPOINTMENT", scheduledAt: inHours(48).toISOString(), transport: { minutesBefore: 5 } }, C.token);
    assert.equal(bad.status, 400);
    const at = inHours(48);
    const r = await call(
      "POST",
      shifts(),
      { title: "Eye clinic", category: "APPOINTMENT", provider: "Dr Naidoo, Frere Hospital", location: "Frere Hospital", scheduledAt: at.toISOString(), transport: { minutesBefore: 60, assigneeId: H.id } },
      C.token
    );
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.provider, "Dr Naidoo, Frere Hospital");
    assert.equal(r.body.needsTransport, true);
    assert.equal(r.body.transports.length, 1);
    assert.equal(r.body.transports[0].ownership, "ASKED", "the driver still has to accept");
    const liftId = r.body.transports[0].id;
    const lift = await prisma.careShift.findUniqueOrThrow({ where: { id: liftId } });
    assert.equal(lift.category, "TRANSPORT");
    assert.equal(lift.scheduledAt.getTime(), at.getTime() - 3600_000);

    const moved = new Date(at.getTime() + 2 * 3600_000);
    assert.equal((await call("PATCH", shifts(`/${r.body.id}`), { scheduledAt: moved.toISOString() }, C.token)).status, 200);
    assert.equal((await prisma.careShift.findUniqueOrThrow({ where: { id: liftId } })).scheduledAt.getTime(), moved.getTime() - 3600_000);

    await call("POST", shifts(`/${r.body.id}/actions`), { action: "cancel", reason: "Clinic moved it to January" }, C.token);
    const after = await prisma.careShift.findUniqueOrThrow({ where: { id: liftId } });
    assert.equal(after.status, "CANCELLED");
    assert.match(after.cancelReason ?? "", /Clinic moved it/);
  });

  it("adds a lift to an existing appointment, and only to appointments", async () => {
    const appt = await call("POST", shifts(), { title: "Physio", category: "APPOINTMENT", scheduledAt: inHours(30).toISOString() }, C.token);
    assert.equal(appt.body.needsTransport, false);
    const lift = await call("POST", shifts(`/${appt.body.id}/transport`), { minutesBefore: 30 }, H.token);
    assert.equal(lift.status, 201, JSON.stringify(lift.body));
    assert.equal(lift.body.ownership, "UNASSIGNED", "nobody has the lift until someone takes it");
    assert.equal(lift.body.transportFor.id, appt.body.id);
    const errand = await call("POST", shifts(), { title: "Pharmacy", category: "ERRAND", scheduledAt: inHours(30).toISOString() }, C.token);
    assert.equal((await call("POST", shifts(`/${errand.body.id}/transport`), {}, C.token)).status, 400);
  });

  it("keeps everyone's shopping additions, guards changes, and tracks who buys what", async () => {
    const [a, b] = await Promise.all([
      call("POST", shop(), { name: "Bread", quantity: "2 loaves" }, C.token),
      call("POST", shop(), { name: "Rooibos tea", note: "The one in the red box" }, H.token),
    ]);
    assert.equal(a.status, 201);
    assert.equal(b.status, 201);
    assert.equal((await call("GET", shop(), undefined, C.token)).body.length, 2, "two people adding at once both land");
    assert.equal((await call("POST", shop(), { name: "" }, C.token)).status, 400);

    const claim = await call("POST", shop(`/${a.body.id}/actions`), { action: "claim" }, H.token);
    assert.equal(claim.body.purchaser.name, "Bongani Helper");
    assert.equal((await call("POST", shop(`/${a.body.id}/actions`), { action: "claim" }, C.token)).status, 409, "someone else already said they'll buy it");

    const stale = await call("PATCH", shop(`/${a.body.id}`), { quantity: "3 loaves", expectedRevision: a.body.revision }, C.token);
    assert.equal(stale.status, 409, "a change based on an old copy is refused, not silently applied");

    const bought = await call("POST", shop(`/${a.body.id}/actions`), { action: "bought" }, H.token);
    assert.ok(bought.body.boughtAt);
    assert.equal(bought.body.boughtBy.name, "Bongani Helper");
    const today = await call("GET", `/api/circles/${circleId}/today`, undefined, C.token);
    assert.equal(today.body.shoppingOpen, 1);

    assert.equal((await call("DELETE", shop(`/${b.body.id}`), undefined, H.token)).status, 200, "the person who added it can remove it");
    const c = await call("POST", shop(), { name: "Milk" }, C.token);
    assert.equal((await call("DELETE", shop(`/${c.body.id}`), undefined, H.token)).status, 403);
  });
});

describe("Documents, activity, consent, notification choices and export", () => {
  let C: { token: string; id: string };
  let H: { token: string; id: string };
  let O: { token: string; id: string };
  let circleId = "";
  const docs = (path = "") => `/api/circles/${circleId}/documents${path}`;
  const PDF = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.from("clinic letter for Gogo, page 1"), Buffer.alloc(2000, 7)]);

  async function upload(token: string, body: Buffer, query: string, name = "letter.pdf") {
    const res = await fetch(`${base}${docs(`/upload?${query}`)}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream", "X-File-Name": name },
      body,
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  }

  before(async () => {
    C = await register("Lindiwe Coordinator", "lindiwe@test.co.za");
    H = await register("Musa Helper", "musa@test.co.za");
    O = await register("Other Helper", "other@test.co.za");
    const created = await call(
      "POST",
      "/api/circles",
      { name: "Ouma's circle", careRecipientName: "Ouma Grace", sharingBasis: "AGREED", sharingAgreement: "Clinic dates and medicines, not finances" },
      C.token
    );
    assert.equal(created.status, 201, JSON.stringify(created.body));
    circleId = created.body.id;
    for (const p of [H, O]) await call("POST", "/api/circles/join", { inviteCode: created.body.inviteCode }, p.token);
  });

  it("stores documents encrypted, checks the real file type, and only shows them to the right people", async () => {
    const r = await upload(C.token, PDF, `title=${encodeURIComponent("Clinic referral letter")}&category=MEDICAL&visibility=SELECTED&allowed=${H.id}`);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.current.mimeType, "application/pdf");
    const id = r.body.id as string;

    const stored = await prisma.documentVersion.findFirstOrThrow({ where: { documentId: id } });
    assert.ok(!Buffer.from(stored.data).includes(Buffer.from("clinic letter")), "the file is not stored in plain form");

    const asHelper = await fetch(`${base}${docs(`/${id}/download`)}`, { headers: { Authorization: `Bearer ${H.token}` } });
    assert.equal(asHelper.status, 200);
    assert.ok(Buffer.from(await asHelper.arrayBuffer()).equals(PDF), "the chosen person gets the exact file back");
    assert.equal(asHelper.headers.get("cache-control"), "private, no-store");

    assert.equal((await call("GET", docs(), undefined, O.token)).body.length, 0, "someone not chosen doesn't see it listed");
    const asOther = await fetch(`${base}${docs(`/${id}/download`)}`, { headers: { Authorization: `Bearer ${O.token}` } });
    assert.equal(asOther.status, 404, "or open it, even with its id");

    const exe = await upload(C.token, Buffer.concat([Buffer.from("MZ"), Buffer.alloc(100)]), "title=Invoice&category=OTHER", "invoice.pdf");
    assert.equal(exe.status, 415, "a program renamed to .pdf is refused");
    const big = await upload(C.token, Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(10 * 1024 * 1024 + 10)]), "title=Big&category=OTHER");
    assert.equal(big.status, 413);

    assert.equal((await upload(H.token, PDF, `documentId=${id}`)).status, 403, "only the uploader or a coordinator replaces it");
    const v2 = await upload(C.token, Buffer.concat([PDF, Buffer.from("page 2")]), `documentId=${id}`);
    assert.equal(v2.status, 201);
    assert.equal(v2.body.current.version, 2);
    assert.equal(v2.body.versions.length, 2, "the earlier version is kept");
  });

  it("shows task history, care updates and visible documents in the activity feed", async () => {
    await call("POST", `/api/circles/${circleId}/shifts`, { title: "Clinic visit", scheduledAt: new Date(Date.now() + 3600_000).toISOString() }, C.token);
    await call("POST", `/api/circles/${circleId}/handoffs`, { summary: "Ouma had a good morning", mood: "GOOD" }, H.token);
    const forHelper = await call("GET", `/api/circles/${circleId}/activity`, undefined, H.token);
    assert.equal(forHelper.status, 200, JSON.stringify(forHelper.body));
    const kinds = new Set(forHelper.body.items.map((i: any) => i.kind));
    assert.ok(kinds.has("task") && kinds.has("update") && kinds.has("document"));
    const forOther = await call("GET", `/api/circles/${circleId}/activity`, undefined, O.token);
    assert.ok(!forOther.body.items.some((i: any) => i.kind === "document"), "documents someone can't see don't show in their feed");
  });

  it("keeps a history of the sharing basis, for coordinators only", async () => {
    assert.equal((await call("PUT", `/api/circles/${circleId}/recipient`, { sharingBasis: "MAYBE" }, C.token)).status, 400);
    await call("PUT", `/api/circles/${circleId}/recipient`, { sharingBasis: "SELF", sharingAgreement: "Everything except finances" }, C.token);
    await call("PUT", `/api/circles/${circleId}/recipient`, { recipientPreferences: "Tea at 10" }, C.token);
    const history = await call("GET", `/api/circles/${circleId}/consent`, undefined, C.token);
    assert.equal(history.body.length, 2, "one record at creation, one for the change; unrelated edits add none");
    assert.equal(history.body[0].basis, "SELF");
    assert.equal(history.body[0].actor.name, "Lindiwe Coordinator");
    assert.equal((await call("GET", `/api/circles/${circleId}/consent`, undefined, H.token)).status, 403);
  });

  it("saves notification choices and holds non-urgent ones during quiet hours", async () => {
    assert.equal((await call("PATCH", "/api/me/preferences", { quietStart: "22:00" }, H.token)).status, 400, "needs both ends");
    assert.equal((await call("PATCH", "/api/me/preferences", { quietStart: "25:00", quietEnd: "07:00" }, H.token)).status, 400);
    const saved = await call("PATCH", "/api/me/preferences", { quietStart: "22:00", quietEnd: "07:00", notifyUpdates: false }, H.token);
    assert.equal(saved.status, 200);
    assert.equal(saved.body.quietEnd, "07:00");

    const { deliveryPlan } = await import("../src/lib/push");
    const prefs = { timezone: "Africa/Johannesburg", quietStart: "22:00", quietEnd: "07:00", notifyAsked: true, notifyReminders: true, notifyUpdates: false };
    const night = new Date("2026-12-14T21:30:00Z"); // 23:30 in Johannesburg
    assert.equal((deliveryPlan(prefs, "reminder", night) as Date).toISOString(), "2026-12-15T05:00:00.000Z", "held until 07:00");
    assert.equal(deliveryPlan(prefs, "urgent", night), "send", "a call for help is never held");
    assert.equal(deliveryPlan(prefs, "update", new Date("2026-12-14T10:00:00Z")), "skip", "turned off");
    assert.equal(deliveryPlan(prefs, "asked", new Date("2026-12-14T10:00:00Z")), "send");
  });

  it("exports what a person can see, without documents they can't", async () => {
    const mine = await call("GET", "/api/me/export", undefined, H.token);
    assert.equal(mine.status, 200);
    const circle = mine.body.circles.find((c: any) => c.name === "Ouma's circle");
    assert.ok(circle.tasks.length >= 1);
    assert.equal(circle.documents.length, 1);
    assert.equal(mine.body.account.email, "musa@test.co.za");
    const other = await call("GET", "/api/me/export", undefined, O.token);
    assert.equal(other.body.circles.find((c: any) => c.name === "Ouma's circle").documents.length, 0);
  });
});

describe("Safe retries and live changes", () => {
  let C: { token: string; id: string };
  let H: { token: string; id: string };
  let circleId = "";
  const keyed = async (method: string, path: string, body: unknown, token: string, key: string) => {
    const res = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "Idempotency-Key": key },
      body: JSON.stringify(body),
    });
    return { status: res.status, replay: res.headers.get("idempotent-replay"), body: await res.json() };
  };

  before(async () => {
    C = await register("Thembi Coordinator", "thembi@test.co.za");
    H = await register("Kagiso Helper", "kagiso@test.co.za");
    const created = await call("POST", "/api/circles", { name: "Tata's circle", careRecipientName: "Tata Joseph" }, C.token);
    circleId = created.body.id;
    await call("POST", "/api/circles/join", { inviteCode: created.body.inviteCode }, H.token);
  });

  it("does a change once even if the phone sends it twice", async () => {
    const path = `/api/circles/${circleId}/shifts`;
    const body = { title: "Evening visit", scheduledAt: new Date(Date.now() + 7200_000).toISOString(), assigneeId: null };
    const first = await keyed("POST", path, body, H.token, "op-visit-1");
    const again = await keyed("POST", path, body, H.token, "op-visit-1");
    assert.equal(first.status, 201);
    assert.equal(again.status, 201);
    assert.equal(again.body.id, first.body.id, "the retry gets the first answer");
    assert.equal(again.replay, "true");
    assert.equal(await prisma.careShift.count({ where: { circleId, title: "Evening visit" } }), 1, "only one task exists");

    const misuse = await keyed("POST", path, { ...body, title: "Something else" }, H.token, "op-visit-1");
    assert.equal(misuse.status, 422, "a key can't be reused for a different change");

    const claim1 = await keyed("POST", `${path}/${first.body.id}/actions`, { action: "claim", expectedRevision: first.body.revision }, H.token, "op-claim-1");
    const claim2 = await keyed("POST", `${path}/${first.body.id}/actions`, { action: "claim", expectedRevision: first.body.revision }, H.token, "op-claim-1");
    assert.equal(claim1.status, 200);
    assert.equal(claim2.status, 200, "a replayed claim isn't reported as a conflict");
    assert.equal(await prisma.taskEvent.count({ where: { shiftId: first.body.id, type: "CLAIMED" } }), 1);
  });

  it("reports changes, waits for the next one, and stops for someone removed from the circle", async () => {
    const changes = (since: number, wait = 0, token = C.token) => call("GET", `/api/circles/${circleId}/changes?since=${since}&wait=${wait}`, undefined, token);
    const now = await changes(-1);
    assert.equal(now.body.changed, true);
    const seq = now.body.seq as number;
    assert.equal((await changes(seq)).body.changed, false, "nothing new yet");

    const started = Date.now();
    const waiting = changes(seq, 8);
    setTimeout(() => {
      call("POST", `/api/circles/${circleId}/handoffs`, { summary: "Tata is resting", mood: "GOOD" }, H.token);
    }, 800);
    const woke = await waiting;
    assert.equal(woke.body.changed, true);
    assert.ok(woke.body.seq > seq);
    assert.ok(Date.now() - started < 5000, "the waiting request answers soon after the change");

    const today = await call("GET", `/api/circles/${circleId}/today`, undefined, C.token);
    assert.equal(typeof today.body.circle.changeSeq, "number");
    const member = today.body.circle.members.find((m: any) => m.user.id === H.id);
    await call("DELETE", `/api/circles/${circleId}/members/${member.id}`, undefined, C.token);
    const removed = await changes(seq, 0, H.token);
    assert.ok([403, 404].includes(removed.status), "a removed member gets no more updates");
  });
});

