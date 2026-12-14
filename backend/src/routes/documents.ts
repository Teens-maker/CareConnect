import express, { Router } from "express";
import type { Document } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { requireMember } from "../lib/membership";
import { AuthRequest } from "../middleware/auth";
import { fail, HttpError, requiredText, ValidationError } from "../lib/validate";
import { MAX_DOCUMENT_BYTES, open, seal, sniff } from "../lib/vault";

// Mounted at /api/circles/:circleId/documents
const router = Router({ mergeParams: true });

const CATEGORIES = ["MEDICAL", "ID", "LEGAL", "INSURANCE", "OTHER"];
const VISIBILITY = ["ALL", "COORDINATORS", "SELECTED"];

/** Who may see a document. Checked on every list, read and download, never trusted from the phone. */
export function canSee(doc: Pick<Document, "visibility" | "allowedUserIds" | "uploadedById">, userId: string, role: string) {
  if (doc.uploadedById === userId) return true;
  if (doc.visibility === "ALL") return true;
  if (doc.visibility === "COORDINATORS") return role === "COORDINATOR";
  return doc.allowedUserIds.includes(userId);
}

const VERSION_FIELDS = { id: true, version: true, fileName: true, mimeType: true, size: true, uploadedById: true, createdAt: true } as const;

async function present(docs: (Document & { versions: { id: string; version: number; fileName: string; mimeType: string; size: number; uploadedById: string; createdAt: Date }[] })[]) {
  const ids = [...new Set(docs.flatMap((d) => [d.uploadedById, ...d.versions.map((v) => v.uploadedById)]))];
  const people = new Map((await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((p) => [p.id, p]));
  return docs.map((d) => ({
    ...d,
    uploadedBy: people.get(d.uploadedById) ?? null,
    current: d.versions[0] ?? null,
    versions: d.versions.map((v) => ({ ...v, uploadedBy: people.get(v.uploadedById) ?? null })),
  }));
}

async function loadVisible(circleId: string, docId: string, userId: string, role: string) {
  const doc = await prisma.document.findFirst({
    where: { id: docId, circleId },
    include: { versions: { select: VERSION_FIELDS, orderBy: { version: "desc" } } },
  });
  // Same answer whether it doesn't exist or isn't yours to see.
  if (!doc || !canSee(doc, userId, role)) throw new HttpError(404, "Document not found");
  return doc;
}

function readSharing(query: Record<string, unknown>, circleMemberIds: Set<string>) {
  const visibility = String(query.visibility || "ALL").toUpperCase();
  if (!VISIBILITY.includes(visibility)) throw new ValidationError("Choose who can see it");
  const allowed = visibility === "SELECTED"
    ? String(query.allowed || "").split(",").map((s) => s.trim()).filter((id) => circleMemberIds.has(id))
    : [];
  return { visibility, allowedUserIds: [...new Set(allowed)] };
}

// GET — documents this person may see
router.get("/", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    const m = await requireMember(req.userId!, circleId);
    const docs = await prisma.document.findMany({
      where: { circleId },
      orderBy: { updatedAt: "desc" },
      include: { versions: { select: VERSION_FIELDS, orderBy: { version: "desc" } } },
    });
    res.json(await present(docs.filter((d) => canSee(d, req.userId!, m.role))));
  } catch (error) {
    fail(res, error, "Documents list error", "Failed to load documents");
  }
});

// POST /upload?title=&category=&visibility=&allowed=id,id&documentId= — the file is the raw request body.
// With documentId, adds a new version of that document (its history is kept).
router.post("/upload", express.raw({ type: () => true, limit: MAX_DOCUMENT_BYTES + 1024 }), async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    const me = req.userId!;
    const m = await requireMember(me, circleId, "write");
    const body = req.body as Buffer;
    if (!Buffer.isBuffer(body) || body.length === 0) throw new ValidationError("The file was empty");
    if (body.length > MAX_DOCUMENT_BYTES) throw new HttpError(413, "Files can be up to 10 MB");
    const kind = sniff(body);
    if (!kind) throw new HttpError(415, "Only PDFs and photos (JPEG, PNG, WebP, HEIC) can be uploaded");

    const rawName = String(req.headers["x-file-name"] || "").replace(/[^\w .()-]/g, "").slice(0, 100);
    const fileName = rawName ? rawName.replace(/\.[^.]*$/, "") + "." + kind.ext : `document.${kind.ext}`;
    const sealed = seal(body);
    const q = req.query as Record<string, unknown>;

    let docId = q.documentId ? String(q.documentId) : null;
    if (docId) {
      const doc = await loadVisible(circleId, docId, me, m.role);
      if (doc.uploadedById !== me && m.role !== "COORDINATOR") throw new HttpError(403, "Only the person who added it or a coordinator can replace it");
      await prisma.$transaction(async (tx) => {
        const last = await tx.documentVersion.findFirst({ where: { documentId: doc.id }, orderBy: { version: "desc" }, select: { version: true } });
        await tx.documentVersion.create({
          data: { ...sealed, version: (last?.version ?? 0) + 1, fileName, mimeType: kind.mime, size: body.length, uploadedById: me, documentId: doc.id },
        });
        await tx.document.update({ where: { id: doc.id }, data: { updatedAt: new Date() } });
      });
    } else {
      const title = requiredText(q.title, "Title", 120);
      const category = String(q.category || "OTHER").toUpperCase();
      if (!CATEGORIES.includes(category)) throw new ValidationError(`category must be one of ${CATEGORIES.join(", ")}`);
      const members = await prisma.circleMember.findMany({ where: { circleId }, select: { userId: true } });
      const sharing = readSharing(q, new Set(members.map((x) => x.userId)));
      const doc = await prisma.document.create({
        data: {
          title,
          category,
          ...sharing,
          uploadedById: me,
          circleId,
          versions: { create: { ...sealed, version: 1, fileName, mimeType: kind.mime, size: body.length, uploadedById: me } },
        },
      });
      docId = doc.id;
    }
    const [result] = await present([await loadVisible(circleId, docId, me, m.role)]);
    res.status(201).json(result);
  } catch (error) {
    fail(res, error, "Document upload error", "Failed to upload the document");
  }
});

// GET /:docId — details and version history
router.get("/:docId", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    const m = await requireMember(req.userId!, circleId);
    const [doc] = await present([await loadVisible(circleId, String(req.params.docId), req.userId!, m.role)]);
    res.json(doc);
  } catch (error) {
    fail(res, error, "Document error", "Failed to load the document");
  }
});

// GET /:docId/download?version=n — decrypts and sends the file after re-checking access
router.get("/:docId/download", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    const m = await requireMember(req.userId!, circleId);
    const doc = await loadVisible(circleId, String(req.params.docId), req.userId!, m.role);
    const wanted = req.query.version ? Number(req.query.version) : doc.versions[0]?.version;
    const v = await prisma.documentVersion.findUnique({ where: { documentId_version: { documentId: doc.id, version: wanted } } });
    if (!v) throw new HttpError(404, "That version doesn't exist");
    const file = open(v);
    res.setHeader("Content-Type", v.mimeType);
    res.setHeader("Content-Length", String(file.length));
    res.setHeader("Content-Disposition", `inline; filename="${v.fileName}"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.end(file);
  } catch (error) {
    fail(res, error, "Document download error", "Failed to open the document");
  }
});

// PATCH /:docId — title, category, who can see it
router.patch("/:docId", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    const m = await requireMember(req.userId!, circleId, "write");
    const doc = await loadVisible(circleId, String(req.params.docId), req.userId!, m.role);
    if (doc.uploadedById !== req.userId && m.role !== "COORDINATOR") throw new HttpError(403, "Only the person who added it or a coordinator can change it");
    const body = req.body ?? {};
    const data: Record<string, unknown> = {};
    if ("title" in body) data.title = requiredText(body.title, "Title", 120);
    if ("category" in body) {
      const c = String(body.category).toUpperCase();
      if (!CATEGORIES.includes(c)) throw new ValidationError("Unknown category");
      data.category = c;
    }
    if ("visibility" in body) {
      const members = await prisma.circleMember.findMany({ where: { circleId }, select: { userId: true } });
      Object.assign(data, readSharing({ visibility: body.visibility, allowed: (body.allowedUserIds ?? []).join(",") }, new Set(members.map((x) => x.userId))));
    }
    await prisma.document.update({ where: { id: doc.id }, data });
    const [fresh] = await present([await loadVisible(circleId, doc.id, req.userId!, m.role)]);
    res.json(fresh);
  } catch (error) {
    fail(res, error, "Document change error", "Failed to change the document");
  }
});

// DELETE /:docId — the person who added it or a coordinator; removes every version
router.delete("/:docId", async (req: AuthRequest, res) => {
  try {
    const circleId = String(req.params.circleId);
    const m = await requireMember(req.userId!, circleId, "write");
    const doc = await loadVisible(circleId, String(req.params.docId), req.userId!, m.role);
    if (doc.uploadedById !== req.userId && m.role !== "COORDINATOR") throw new HttpError(403, "Only the person who added it or a coordinator can delete it");
    await prisma.document.delete({ where: { id: doc.id } });
    res.json({ deleted: true, id: doc.id });
  } catch (error) {
    fail(res, error, "Document delete error", "Failed to delete the document");
  }
});

export default router;
