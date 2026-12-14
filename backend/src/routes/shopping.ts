import { Router } from "express";
import { prisma } from "../lib/prisma";
import { requireMember } from "../lib/membership";
import { AuthRequest } from "../middleware/auth";
import { fail, HttpError, requiredText, text, ValidationError } from "../lib/validate";

// Mounted at /api/circles/:circleId/shopping
const router = Router({ mergeParams: true });

const PERSON = { select: { id: true, name: true } } as const;
const BOUGHT_SHOWN_FOR_MS = 7 * 24 * 3600 * 1000;

async function withPeople(items: Awaited<ReturnType<typeof prisma.shoppingItem.findMany>>) {
  const ids = [...new Set(items.flatMap((i) => [i.addedById, i.purchaserId, i.boughtById]).filter(Boolean) as string[])];
  const people = await prisma.user.findMany({ where: { id: { in: ids } }, ...PERSON });
  const byId = new Map(people.map((p) => [p.id, p]));
  return items.map((i) => ({
    ...i,
    addedBy: byId.get(i.addedById) ?? null,
    purchaser: i.purchaserId ? byId.get(i.purchaserId) ?? null : null,
    boughtBy: i.boughtById ? byId.get(i.boughtById) ?? null : null,
  }));
}

async function loadItem(circleId: string, itemId: string) {
  const item = await prisma.shoppingItem.findFirst({ where: { id: itemId, circleId } });
  if (!item) throw new HttpError(404, "That item isn't on the list any more");
  return item;
}

/** Applies a change only if nobody else changed the item first. */
async function update(item: { id: string; revision: number }, expected: unknown, data: Record<string, unknown>) {
  if (expected !== undefined && Number(expected) !== item.revision) {
    throw new HttpError(409, "Someone changed this item while you were looking");
  }
  const r = await prisma.shoppingItem.updateMany({ where: { id: item.id, revision: item.revision }, data: { ...data, revision: { increment: 1 } } });
  if (r.count === 0) throw new HttpError(409, "Someone changed this item while you were looking");
  const [fresh] = await withPeople([await prisma.shoppingItem.findUniqueOrThrow({ where: { id: item.id } })]);
  return fresh;
}

// GET — still to buy, plus what was bought in the last week
router.get("/", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    await requireMember(req.userId!, circleId);
    const items = await prisma.shoppingItem.findMany({
      where: { circleId, OR: [{ boughtAt: null }, { boughtAt: { gt: new Date(Date.now() - BOUGHT_SHOWN_FOR_MS) } }] },
      orderBy: [{ boughtAt: { sort: "desc", nulls: "first" } }, { createdAt: "asc" }],
      take: 300,
    });
    res.json(await withPeople(items));
  } catch (error) {
    fail(res, error, "Shopping list error", "Failed to load the shopping list");
  }
});

// POST — add an item
router.post("/", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    await requireMember(req.userId!, circleId, "write");
    const item = await prisma.shoppingItem.create({
      data: {
        name: requiredText(req.body?.name, "Item", 120),
        quantity: text(req.body?.quantity, "Quantity", { max: 40, required: false }) ?? null,
        note: text(req.body?.note, "Note", { max: 200, required: false }) ?? null,
        addedById: req.userId!,
        circleId,
      },
    });
    const [withNames] = await withPeople([item]);
    res.status(201).json(withNames);
  } catch (error) {
    fail(res, error, "Add shopping item error", "Failed to add the item");
  }
});

// PATCH /:itemId — change name, quantity or note
router.patch("/:itemId", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    await requireMember(req.userId!, circleId, "write");
    const item = await loadItem(circleId, String(req.params.itemId));
    const body = req.body ?? {};
    const data: Record<string, unknown> = {};
    if ("name" in body) data.name = requiredText(body.name, "Item", 120);
    if ("quantity" in body) data.quantity = text(body.quantity, "Quantity", { max: 40, required: false }) ?? null;
    if ("note" in body) data.note = text(body.note, "Note", { max: 200, required: false }) ?? null;
    if (Object.keys(data).length === 0) throw new ValidationError("Nothing to change");
    res.json(await update(item, body.expectedRevision, data));
  } catch (error) {
    fail(res, error, "Edit shopping item error", "Failed to change the item");
  }
});

// POST /:itemId/actions — claim ("I'll buy it"), unclaim, bought, unbought
router.post("/:itemId/actions", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    const me = req.userId!;
    await requireMember(me, circleId, "write");
    const item = await loadItem(circleId, String(req.params.itemId));
    const action = String(req.body?.action);
    let data: Record<string, unknown>;
    switch (action) {
      case "claim":
        if (item.boughtAt) throw new HttpError(409, "Already bought");
        if (item.purchaserId && item.purchaserId !== me) throw new HttpError(409, "Someone else said they'll buy this");
        data = { purchaserId: me };
        break;
      case "unclaim":
        if (item.purchaserId !== me) throw new HttpError(409, "You haven't said you'll buy this");
        data = { purchaserId: null };
        break;
      case "bought":
        if (item.boughtAt) throw new HttpError(409, "Already bought");
        data = { boughtAt: new Date(), boughtById: me, purchaserId: item.purchaserId ?? me };
        break;
      case "unbought":
        if (!item.boughtAt) throw new HttpError(409, "Not bought yet");
        data = { boughtAt: null, boughtById: null };
        break;
      default:
        throw new ValidationError("Unknown action");
    }
    res.json(await update(item, req.body?.expectedRevision, data));
  } catch (error) {
    fail(res, error, "Shopping action error", "Failed to update the item");
  }
});

// DELETE /:itemId — the person who added it or a coordinator
router.delete("/:itemId", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    const m = await requireMember(req.userId!, circleId, "write");
    const item = await loadItem(circleId, String(req.params.itemId));
    if (m.role !== "COORDINATOR" && item.addedById !== req.userId) {
      throw new HttpError(403, "Only the person who added it or a coordinator can remove it");
    }
    await prisma.shoppingItem.delete({ where: { id: item.id } });
    res.json({ deleted: true, id: item.id });
  } catch (error) {
    fail(res, error, "Remove shopping item error", "Failed to remove the item");
  }
});

export default router;
