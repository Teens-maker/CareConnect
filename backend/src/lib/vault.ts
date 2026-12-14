import crypto from "crypto";
import { config } from "../config";
import { HttpError } from "./validate";

/** AES-256-GCM encryption for stored documents. The key comes from DOCUMENTS_KEY. */
function key() {
  if (!config.documentsKey) throw new HttpError(503, "Documents aren't set up on this server yet");
  return crypto.createHash("sha256").update(`careconnect-documents:${config.documentsKey}`).digest();
}

export function seal(plain: Buffer) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain), cipher.final()]);
  return { iv, tag: cipher.getAuthTag(), data, sha256: crypto.createHash("sha256").update(plain).digest("hex") };
}

export function open(sealed: { iv: Uint8Array; tag: Uint8Array; data: Uint8Array }) {
  const decipher = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(sealed.iv));
  decipher.setAuthTag(Buffer.from(sealed.tag));
  return Buffer.concat([decipher.update(Buffer.from(sealed.data)), decipher.final()]);
}

/**
 * Works out what a file really is from its first bytes, ignoring its name and the
 * type the phone claimed. Anything not on this list is refused before it's stored.
 */
export function sniff(buf: Buffer): { mime: string; ext: string } | null {
  const at = (offset: number, bytes: number[]) => bytes.every((b, i) => buf[offset + i] === b);
  const ascii = (offset: number, text: string) => buf.subarray(offset, offset + text.length).toString("latin1") === text;
  if (ascii(0, "%PDF-")) return { mime: "application/pdf", ext: "pdf" };
  if (at(0, [0xff, 0xd8, 0xff])) return { mime: "image/jpeg", ext: "jpg" };
  if (at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: "image/png", ext: "png" };
  if (ascii(0, "RIFF") && ascii(8, "WEBP")) return { mime: "image/webp", ext: "webp" };
  if (ascii(4, "ftyp") && ["heic", "heix", "mif1", "msf1", "hevc"].includes(buf.subarray(8, 12).toString("latin1"))) {
    return { mime: "image/heic", ext: "heic" };
  }
  return null;
}

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
