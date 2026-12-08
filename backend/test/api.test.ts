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
    'TRUNCATE "PushToken","PasswordReset","TaskEvent","HandoffNote","EmergencyContact","CircleInvite","CareShift","CircleMember","CareCircle","User" CASCADE'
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
