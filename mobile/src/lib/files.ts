import { Platform } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { apiUrl, authHeader, ApiError, CareDocument, DocumentCategory, DocumentVisibility } from "./api";

export const SHARING_LABELS = {
  SELF: "They set it up or agreed themselves",
  AGREED: "They agreed to share with the family",
  REPRESENTATIVE: "I'm their legal representative",
  OTHER: "Something else (explain below)",
} as const;

export type PickedFile = { uri: string; name: string; size?: number; mimeType?: string; file?: File };

/** Opens the phone's file picker for a PDF or photo. */
export async function pickFile(): Promise<PickedFile | null> {
  const r = await DocumentPicker.getDocumentAsync({
    type: ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic"],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (r.canceled || !r.assets?.[0]) return null;
  const a = r.assets[0];
  return { uri: a.uri, name: a.name, size: a.size ?? undefined, mimeType: a.mimeType ?? undefined, file: (a as { file?: File }).file };
}

function errorFrom(status: number, body: string) {
  let message = `Upload failed (${status})`;
  try {
    message = (JSON.parse(body) as { error?: string }).error ?? message;
  } catch {
    // not JSON
  }
  return new ApiError(status, message);
}

/** Uploads a picked file as a new document, or as a new version when documentId is given. */
export async function uploadDocument(
  circleId: string,
  file: PickedFile,
  meta: { title?: string; category?: DocumentCategory; visibility?: DocumentVisibility; allowed?: string[]; documentId?: string }
): Promise<CareDocument> {
  const q = new URLSearchParams();
  if (meta.documentId) q.set("documentId", meta.documentId);
  if (meta.title) q.set("title", meta.title);
  if (meta.category) q.set("category", meta.category);
  if (meta.visibility) q.set("visibility", meta.visibility);
  if (meta.allowed?.length) q.set("allowed", meta.allowed.join(","));
  const url = apiUrl(`/api/circles/${circleId}/documents/upload?${q.toString()}`);
  const headers = { ...(await authHeader()), "Content-Type": "application/octet-stream", "X-File-Name": file.name.replace(/[^\w .()-]/g, "") };

  if (Platform.OS === "web") {
    const blob = file.file ?? (await (await fetch(file.uri)).blob());
    let res: Response;
    try {
      res = await fetch(url, { method: "POST", headers, body: blob });
    } catch {
      throw new ApiError(0, "No connection right now. Check your signal and try again.");
    }
    const text = await res.text();
    if (!res.ok) throw errorFrom(res.status, text);
    return JSON.parse(text) as CareDocument;
  }

  let res: FileSystem.FileSystemUploadResult;
  try {
    res = await FileSystem.uploadAsync(url, file.uri, {
      httpMethod: "POST",
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      headers,
    });
  } catch {
    throw new ApiError(0, "No connection right now. Check your signal and try again.");
  }
  if (res.status >= 400) throw errorFrom(res.status, res.body);
  return JSON.parse(res.body) as CareDocument;
}

/**
 * Opens a document. The file is fetched through the API (which re-checks access),
 * kept only in this phone's cache, and handed to the phone's viewer.
 */
export async function openDocument(circleId: string, doc: CareDocument, version?: number) {
  const url = apiUrl(`/api/circles/${circleId}/documents/${doc.id}/download${version ? `?version=${version}` : ""}`);
  const headers = await authHeader();
  if (Platform.OS === "web") {
    const res = await fetch(url, { headers });
    if (!res.ok) throw errorFrom(res.status, await res.text());
    const blobUrl = URL.createObjectURL(await res.blob());
    window.open(blobUrl, "_blank");
    return;
  }
  const v = version ? doc.versions.find((x) => x.version === version) : doc.current;
  const target = `${FileSystem.cacheDirectory}doc-${doc.id}-${v?.version ?? "latest"}-${v?.fileName ?? "file"}`;
  const res = await FileSystem.downloadAsync(url, target, { headers });
  if (res.status >= 400) {
    await FileSystem.deleteAsync(target, { idempotent: true });
    throw new ApiError(res.status, res.status === 404 ? "You can't open this document any more." : "Couldn't open the document.");
  }
  await Sharing.shareAsync(res.uri, { mimeType: v?.mimeType, dialogTitle: doc.title, UTI: v?.mimeType === "application/pdf" ? "com.adobe.pdf" : undefined });
}

/** Saves the person's data export to a file and opens the share sheet (or downloads it on web). */
export async function saveExport(data: unknown) {
  const json = JSON.stringify(data, null, 2);
  const name = `careconnect-export-${new Date().toISOString().slice(0, 10)}.json`;
  if (Platform.OS === "web") {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    a.download = name;
    a.click();
    return;
  }
  const path = `${FileSystem.cacheDirectory}${name}`;
  await FileSystem.writeAsStringAsync(path, json);
  await Sharing.shareAsync(path, { mimeType: "application/json", dialogTitle: "Your CareConnect data" });
}

export function fileSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
