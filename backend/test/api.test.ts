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
    'TRUNCATE "ShoppingItem","TaskSeries","PushToken","PasswordReset","TaskEvent","HandoffNote","EmergencyContact","CircleInvite","CareShift","CircleMember","CareCircle","User" CASCADE'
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

