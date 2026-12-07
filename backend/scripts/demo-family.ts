/**
 * Adds three pretend family members and some tasks to your circle, so you can test
 * asking, accepting, declining and taking tasks without finding real people.
 *
 *   npm run demo -- you@example.com            add (or reset) the demo family
 *   npm run demo -- you@example.com --remove   take them out again
 *
 * Sign in as any of them (in a second browser window or another phone) with the
 * emails printed at the end and the password "careconnect123".
 * Development only: it refuses to run when NODE_ENV is production.
 */
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma";

const PASSWORD = "careconnect123";
const DEMO = [
  { email: "thandi.demo@careconnect.test", name: "Thandi Mokoena", phone: "+27820000001", role: "MEMBER" },
  { email: "sipho.demo@careconnect.test", name: "Sipho Dlamini", phone: "+27820000002", role: "MEMBER" },
  { email: "lerato.demo@careconnect.test", name: "Lerato Khumalo", phone: "+27820000003", role: "VIEWER" },
];

function at(daysFromToday: number, hour: number) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  d.setHours(hour, 0, 0, 0);
  return d;
}

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("The demo family is for development only.");
  const email = process.argv[2]?.trim().toLowerCase();
  const remove = process.argv.includes("--remove");
  if (!email || email.startsWith("--")) throw new Error("Usage: npm run demo -- you@example.com [--remove]");

  const me = await prisma.user.findUnique({ where: { email } });
  if (!me) throw new Error(`No account for ${email}. Sign up in the app first.`);

  const existing = await prisma.user.findMany({ where: { email: { in: DEMO.map((d) => d.email) } } });
  const oldIds = existing.map((u) => u.id);

  if (remove) {
    await prisma.careShift.deleteMany({ where: { OR: [{ createdById: { in: oldIds } }, { assigneeId: { in: oldIds } }] } });
    await prisma.user.deleteMany({ where: { id: { in: oldIds } } });
    console.log("Demo family removed.");
    return;
  }

  const membership = await prisma.circleMember.findFirst({
    where: { userId: me.id, role: "COORDINATOR" },
    include: { circle: true },
    orderBy: { joinedAt: "asc" },
  });
  if (!membership) throw new Error("Create a circle in the app first (you need to be its coordinator).");
  const circle = membership.circle;
  const who = circle.careRecipientName;

  // Start clean each time: old demo tasks and updates in this circle go.
  if (oldIds.length) {
    await prisma.careShift.deleteMany({
      where: { circleId: circle.id, OR: [{ createdById: { in: oldIds } }, { assigneeId: { in: oldIds } }] },
    });
    await prisma.handoffNote.deleteMany({ where: { circleId: circle.id, authorId: { in: oldIds } } });
  }

  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const people: Record<string, string> = {};
  for (const d of DEMO) {
    const user = await prisma.user.upsert({
      where: { email: d.email },
      update: { name: d.name, phone: d.phone },
      create: { email: d.email, name: d.name, phone: d.phone, passwordHash },
    });
    await prisma.circleMember.upsert({
      where: { userId_circleId: { userId: user.id, circleId: circle.id } },
      update: { role: d.role },
      create: { userId: user.id, circleId: circle.id, role: d.role },
    });
    people[d.name.split(" ")[0]] = user.id;
  }
  const { Thandi: thandi, Sipho: sipho } = people;
  const first = (name: string) => name.split(" ")[0];

  async function task(t: {
    title: string;
    category: string;
    when: Date;
    by: string;
    ownership: "UNASSIGNED" | "ASKED" | "ACCEPTED";
    to?: string;
    toName?: string;
    notes?: string;
    location?: string;
  }) {
    const shift = await prisma.careShift.create({
      data: {
        title: t.title,
        category: t.category,
        scheduledAt: t.when,
        ownership: t.ownership,
        assigneeId: t.to ?? null,
        askedAt: t.ownership === "ASKED" ? new Date() : null,
        notes: t.notes,
        location: t.location,
        circleId: circle.id,
        createdById: t.by,
      },
    });
    const base = { shiftId: shift.id, circleId: circle.id };
    await prisma.taskEvent.create({ data: { ...base, type: "CREATED", actorId: t.by } });
    if (t.ownership === "ASKED") {
      await prisma.taskEvent.create({ data: { ...base, type: "ASKED", message: first(t.toName!), actorId: t.by } });
    }
    if (t.ownership === "ACCEPTED" && t.to) {
      await prisma.taskEvent.create({ data: { ...base, type: "CLAIMED", actorId: t.to } });
    }
  }

  await task({
    title: "Collect chronic medicine",
    category: "MEDICATION",
    when: at(1, 10),
    by: thandi,
    ownership: "ASKED",
    to: me.id,
    toName: me.name,
    notes: `Bring ${first(who)}'s clinic card. The pharmacy queue is shorter before 11.`,
    location: "Community clinic",
  });
  await task({
    title: "Eye appointment",
    category: "APPOINTMENT",
    when: at(2, 9),
    by: me.id,
    ownership: "ASKED",
    to: thandi,
    toName: "Thandi",
    notes: "Needs a lift there and back.",
  });
  await task({ title: "Buy groceries", category: "ERRAND", when: at(3, 12), by: sipho, ownership: "UNASSIGNED", notes: "Bread, milk, tea, porridge" });
  await task({ title: "Evening visit", category: "SHIFT", when: at(0, 18), by: sipho, ownership: "ACCEPTED", to: sipho });
  if (!circle.homeAddress) {
    await prisma.careCircle.update({
      where: { id: circle.id },
      data: {
        homeAddress: "12 Ndlovu Street, NU 5, Mdantsane, 5219",
        homeDirections: "Blue gate opposite the spaza shop. Spare key with Mrs Dube next door.",
      },
    });
  }
  await prisma.handoffNote.create({
    data: {
      circleId: circle.id,
      authorId: thandi,
      mood: "GOOD",
      summary: `Visited ${first(who)} this afternoon. Ate well and was in good spirits. Medicine is running low.`,
    },
  });

  console.log(`\nDemo family added to "${circle.name}" (caring for ${who}).\n`);
  console.log("Sign in as any of them with the password: " + PASSWORD);
  for (const d of DEMO) console.log(`  ${d.name.padEnd(16)} ${d.email.padEnd(32)} ${d.role === "VIEWER" ? "View only" : "Helper"}`);
  console.log(`\nWaiting for you:   "Collect chronic medicine" (Thandi asked you)`);
  console.log(`Waiting for Thandi: "Eye appointment" (sign in as Thandi to accept or decline)`);
  console.log(`Nobody has it:     "Buy groceries"\n`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
