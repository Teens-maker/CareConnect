import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const API_URL = process.env.EXPO_PUBLIC_API_URL || "http://localhost:8000";

/** Public web pages served by the API: privacy policy, account deletion, invite links. */
export const WEB = {
  privacy: `${API_URL}/privacy`,
  deleteAccount: `${API_URL}/delete-account`,
  join: (code: string) => `${API_URL}/join/${code.replace(/\s/g, "")}`,
};

const TOKEN_KEY = "careconnect_jwt_token";
const USER_KEY = "careconnect_user";
const CIRCLE_KEY = "careconnect_active_circle_id";

export type ShiftCategory = "MEDICATION" | "SHIFT" | "APPOINTMENT" | "ERRAND" | "TRANSPORT";
export type ShiftStatus = "SCHEDULED" | "COMPLETED" | "CANCELLED";
export type Ownership = "UNASSIGNED" | "ASKED" | "ACCEPTED";
export type HandoffMood = "GOOD" | "FAIR" | "NEEDS_ATTENTION";
export type CircleRole = "COORDINATOR" | "MEMBER" | "VIEWER";
export type TaskAction =
  | "accept"
  | "decline"
  | "claim"
  | "release"
  | "ask"
  | "complete"
  | "reopen"
  | "remind"
  | "acknowledge"
  | "cancel"
  | "amend";

export interface Repeat {
  frequency: "DAILY" | "WEEKLY";
  /** 0 = Sunday … 6 = Saturday */
  weekdays?: number[];
  /** Last day, "YYYY-MM-DD" */
  until?: string | null;
}

export interface TaskSeriesInfo {
  id: string;
  frequency: "DAILY" | "WEEKLY";
  weekdays: number[];
  timeOfDay: string;
  endDate?: string | null;
  ownership: Ownership;
  assigneeId?: string | null;
}

export interface User {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
}

export interface CareCircleSummary {
  id: string;
  name: string;
  careRecipientName: string;
  inviteCode: string;
  role: CircleRole;
}

export interface CareShift {
  id: string;
  title: string;
  category: ShiftCategory;
  scheduledAt: string;
  status: ShiftStatus;
  ownership: Ownership;
  revision: number;
  notes?: string | null;
  location?: string | null;
  askedAt?: string | null;
  completedAt?: string | null;
  createdById?: string | null;
  respondBy?: string | null;
  result?: "DONE" | "NOT_DONE" | null;
  outcome?: string | null;
  cancelledAt?: string | null;
  cancelReason?: string | null;
  remindedAt?: string | null;
  overdueAt?: string | null;
  acknowledgedAt?: string | null;
  source?: string | null;
  seriesId?: string | null;
  seriesKey?: string | null;
  series?: TaskSeriesInfo | null;
  provider?: string | null;
  needsTransport?: boolean;
  transports?: { id: string; ownership: Ownership; status: ShiftStatus; scheduledAt: string; assignee?: { id: string; name: string } | null }[];
  transportFor?: { id: string; title: string; scheduledAt: string; location?: string | null } | null;
  assignee?: { id: string; name: string; phone?: string | null } | null;
  completedBy?: { id: string; name: string } | null;
}

export interface TaskEvent {
  id: string;
  type:
    | "CREATED"
    | "ASKED"
    | "ACCEPTED"
    | "DECLINED"
    | "CLAIMED"
    | "RELEASED"
    | "COMPLETED"
    | "REOPENED"
    | "REMINDED"
    | "NOTE"
    | "EXPIRED"
    | "CANCELLED"
    | "ACKNOWLEDGED"
    | "AMENDED"
    | "EDITED"
    | "REMINDER_SENT"
    | "OVERDUE_ALERT";
  message?: string | null;
  createdAt: string;
  actor: { id: string; name: string };
}

export interface HandoffNote {
  id: string;
  summary: string;
  mood?: HandoffMood | null;
  createdAt: string;
  author: { id: string; name: string };
}

export interface CircleMemberInfo {
  id: string;
  role: CircleRole;
  user: User;
}

export interface EmergencyContact {
  id: string;
  name: string;
  phone: string;
  relationship?: string | null;
  lastCheckedAt: string;
}

export interface CircleInvite {
  id: string;
  phone: string;
  role: CircleRole;
  code?: string;
  expiresAt: string;
  createdAt: string;
}

export interface TodayResponse {
  currentUserRole: CircleRole;
  circle: {
    id: string;
    name: string;
    careRecipientName: string;
    recipientPreferences?: string | null;
    sharingAgreement?: string | null;
    sharingBasis?: SharingBasis | null;
    homeAddress?: string | null;
    homeDirections?: string | null;
    inviteCode: string;
    /** Goes up whenever anything in the circle changes. */
    changeSeq?: number;
    members: CircleMemberInfo[];
    shifts: CareShift[];
    handoffNotes: HandoffNote[];
    contacts: EmergencyContact[];
    invites: CircleInvite[];
  };
  /** Items on the shopping list nobody has bought yet. */
  shoppingOpen?: number;
}

export type DocumentCategory = "MEDICAL" | "ID" | "LEGAL" | "INSURANCE" | "OTHER";
export type DocumentVisibility = "ALL" | "COORDINATORS" | "SELECTED";

export interface DocumentVersionInfo {
  id: string;
  version: number;
  fileName: string;
  mimeType: string;
  size: number;
  createdAt: string;
  uploadedBy: { id: string; name: string } | null;
}

export interface CareDocument {
  id: string;
  title: string;
  category: DocumentCategory;
  visibility: DocumentVisibility;
  allowedUserIds: string[];
  createdAt: string;
  updatedAt: string;
  uploadedBy: { id: string; name: string } | null;
  current: DocumentVersionInfo | null;
  versions: DocumentVersionInfo[];
}

export interface ActivityItem {
  id: string;
  kind: "task" | "update" | "document";
  type: string;
  message?: string | null;
  createdAt: string;
  actor: { id: string; name: string };
  task?: { id: string; title: string; category: ShiftCategory };
  document?: { id: string; title: string };
}

export interface Preferences {
  timezone: string;
  quietStart: string | null;
  quietEnd: string | null;
  notifyAsked: boolean;
  notifyReminders: boolean;
  notifyUpdates: boolean;
}

export type SharingBasis = "SELF" | "AGREED" | "REPRESENTATIVE" | "OTHER";

export interface ConsentRecord {
  id: string;
  basis?: SharingBasis | null;
  agreement?: string | null;
  createdAt: string;
  actor: { id: string; name: string } | null;
}

export interface ShoppingItem {
  id: string;
  name: string;
  quantity?: string | null;
  note?: string | null;
  revision: number;
  createdAt: string;
  boughtAt?: string | null;
  addedBy: { id: string; name: string } | null;
  purchaser: { id: string; name: string } | null;
  boughtBy: { id: string; name: string } | null;
}

/** An error from the API, with the HTTP status (0 when the server couldn't be reached). */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public current?: CareShift
  ) {
    super(message);
  }
  get isAuthError() {
    return this.status === 401;
  }
  get isOffline() {
    return this.status === 0;
  }
  get isConflict() {
    return this.status === 409;
  }
}

// The sign-in token lives in the phone's secure storage (Keychain / Keystore).
// SecureStore doesn't exist on web, so the browser preview falls back to AsyncStorage.
const tokenStore = {
  get: () => (Platform.OS === "web" ? AsyncStorage.getItem(TOKEN_KEY) : SecureStore.getItemAsync(TOKEN_KEY)),
  set: (value: string) =>
    Platform.OS === "web" ? AsyncStorage.setItem(TOKEN_KEY, value) : SecureStore.setItemAsync(TOKEN_KEY, value),
  clear: () => (Platform.OS === "web" ? AsyncStorage.removeItem(TOKEN_KEY) : SecureStore.deleteItemAsync(TOKEN_KEY)),
};

export async function saveSession(token: string, user: User) {
  await tokenStore.set(token);
  await AsyncStorage.setItem(USER_KEY, JSON.stringify(user));
}

export async function saveUser(user: User) {
  await AsyncStorage.setItem(USER_KEY, JSON.stringify(user));
}

export async function getSession(): Promise<{ token: string | null; user: User | null }> {
  const token = await tokenStore.get();
  const rawUser = await AsyncStorage.getItem(USER_KEY);
  return { token, user: rawUser ? (JSON.parse(rawUser) as User) : null };
}

/** Replaces the stored token after a password change (other phones are signed out). */
export async function replaceToken(token: string) {
  await tokenStore.set(token);
}

export async function clearSession() {
  await tokenStore.clear();
  // Also remove a token left in AsyncStorage by older versions of the app.
  await AsyncStorage.multiRemove([TOKEN_KEY, USER_KEY, CIRCLE_KEY]);
  // Saved circle data and unsent changes belong to this person: they go when they sign out.
  const { forgetCircleCache } = await import("./cache");
  await forgetCircleCache();
  const { clearPendingChanges } = await import("./queue");
  await clearPendingChanges();
}

export async function setActiveCircleId(circleId: string) {
  await AsyncStorage.setItem(CIRCLE_KEY, circleId);
}

export async function getActiveCircleId(): Promise<string | null> {
  return AsyncStorage.getItem(CIRCLE_KEY);
}

/** For file uploads and downloads that can't go through `request` (they aren't JSON). */
export async function authHeader(): Promise<Record<string, string>> {
  const token = await tokenStore.get();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function apiUrl(path: string) {
  return `${API_URL}${path}`;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await tokenStore.get();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { ...options, headers });
  } catch {
    throw new ApiError(0, "No connection right now. Check your signal and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, data.error || `Request failed (${res.status})`, data.current);
  }
  return data as T;
}

/** A change sent with an Idempotency-Key, so sending it again (after a dropped connection) can't do it twice. */
export const sendChange = <T>(method: "POST" | "PATCH" | "PUT" | "DELETE", path: string, body: unknown, key: string) =>
  request<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "Idempotency-Key": key } });

const post = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
const put = <T>(path: string, body: unknown) => request<T>(path, { method: "PUT", body: JSON.stringify(body) });
const patch = <T>(path: string, body: unknown) => request<T>(path, { method: "PATCH", body: JSON.stringify(body) });
const del = <T>(path: string) => request<T>(path, { method: "DELETE" });

export type TaskActionExtra = {
  assigneeId?: string;
  reason?: string;
  via?: string;
  scope?: "series";
  respondBy?: string | null;
  result?: "DONE" | "NOT_DONE";
  outcome?: string;
  note?: string;
};

/** The request behind a task action, so the same change can be queued while offline. */
export function taskActionRequest(circleId: string, shift: CareShift, action: TaskAction, extra: TaskActionExtra = {}) {
  return {
    path: `/api/circles/${circleId}/shifts/${shift.id}/actions`,
    body: { action, expectedRevision: shift.revision, ...extra },
  };
}

export const api = {
  register: (name: string, email: string, password: string, phone?: string) =>
    post<{ token: string; user: User }>("/api/auth/register", { name, email, password, phone: phone || undefined }),
  login: (email: string, password: string) => post<{ token: string; user: User }>("/api/auth/login", { email, password }),
  forgotPassword: (email: string) => post<{ message: string }>("/api/auth/forgot-password", { email }),
  resetPassword: (email: string, code: string, password: string) =>
    post<{ token: string; user: User }>("/api/auth/reset-password", { email, code, password }),
  me: () => request<User>("/api/me"),
  changePassword: (currentPassword: string, newPassword: string) =>
    post<{ token: string }>("/api/me/password", { currentPassword, newPassword }),
  signOutEverywhere: () => post("/api/me/sign-out-everywhere"),
  deleteAccount: (password: string) =>
    request<{ deleted: true }>("/api/me", { method: "DELETE", body: JSON.stringify({ password }) }),
  savePushToken: (token: string, platform: string) => post("/api/me/push-tokens", { token, platform }),
  deletePushToken: (token: string) =>
    request("/api/me/push-tokens", { method: "DELETE", body: JSON.stringify({ token }) }),
  updateMe: (data: { name?: string; phone?: string | null }) => patch<User>("/api/me", data),

  listCircles: () => request<CareCircleSummary[]>("/api/circles"),
  createCircle: (name: string, careRecipientName: string, sharingBasis?: SharingBasis | null) =>
    post<CareCircleSummary>("/api/circles", { name, careRecipientName, sharingBasis: sharingBasis ?? undefined }),
  joinCircle: (inviteCode: string) =>
    post<{ message: string; circle: CareCircleSummary }>("/api/circles/join", { inviteCode }),
  getToday: (circleId: string) => request<TodayResponse>(`/api/circles/${circleId}/today`),

  updateRecipient: (
    circleId: string,
    data: {
      careRecipientName?: string;
      recipientPreferences?: string | null;
      sharingAgreement?: string | null;
      sharingBasis?: SharingBasis | null;
      homeAddress?: string | null;
      homeDirections?: string | null;
    }
  ) => put(`/api/circles/${circleId}/recipient`, data),
  changeRole: (circleId: string, memberId: string, role: CircleRole) =>
    patch(`/api/circles/${circleId}/members/${memberId}`, { role }),
  removeMember: (circleId: string, memberId: string) => del(`/api/circles/${circleId}/members/${memberId}`),

  createInvite: (circleId: string, phone: string, role: "MEMBER" | "VIEWER") =>
    post<CircleInvite & { code: string }>(`/api/circles/${circleId}/invites`, { phone, role }),
  cancelInvite: (circleId: string, inviteId: string) => del(`/api/circles/${circleId}/invites/${inviteId}`),

  addContact: (circleId: string, data: { name: string; phone: string; relationship?: string }) =>
    post<EmergencyContact>(`/api/circles/${circleId}/contacts`, data),
  checkContact: (circleId: string, contactId: string) => post(`/api/circles/${circleId}/contacts/${contactId}/checked`),
  deleteContact: (circleId: string, contactId: string) => del(`/api/circles/${circleId}/contacts/${contactId}`),

  createShift: (
    circleId: string,
    payload: {
      title: string;
      category?: ShiftCategory;
      scheduledAt: string;
      assigneeId?: string | null;
      notes?: string;
      location?: string;
      source?: string;
      provider?: string;
      transport?: { minutesBefore: number; assigneeId: string | null } | null;
      repeat?: Repeat | null;
      respondBy?: string | null;
    }
  ) => post<CareShift>(`/api/circles/${circleId}/shifts`, payload),
  editShift: (
    circleId: string,
    shift: CareShift,
    changes: {
      title?: string;
      notes?: string | null;
      location?: string | null;
      source?: string | null;
      provider?: string | null;
      scheduledAt?: string;
    },
    scope: "this" | "future" = "this"
  ) => patch<CareShift>(`/api/circles/${circleId}/shifts/${shift.id}`, { ...changes, scope, expectedRevision: shift.revision }),
  addLift: (circleId: string, shiftId: string, lift: { minutesBefore: number; assigneeId: string | null }) =>
    post<CareShift>(`/api/circles/${circleId}/shifts/${shiftId}/transport`, lift),
  getShopping: (circleId: string) => request<ShoppingItem[]>(`/api/circles/${circleId}/shopping`),
  addShoppingItem: (circleId: string, item: { name: string; quantity?: string; note?: string }) =>
    post<ShoppingItem>(`/api/circles/${circleId}/shopping`, item),
  shoppingAction: (circleId: string, item: ShoppingItem, action: "claim" | "unclaim" | "bought" | "unbought") =>
    post<ShoppingItem>(`/api/circles/${circleId}/shopping/${item.id}/actions`, { action, expectedRevision: item.revision }),
  removeShoppingItem: (circleId: string, itemId: string) => del(`/api/circles/${circleId}/shopping/${itemId}`),
  listDocuments: (circleId: string) => request<CareDocument[]>(`/api/circles/${circleId}/documents`),
  updateDocument: (
    circleId: string,
    docId: string,
    changes: { title?: string; category?: DocumentCategory; visibility?: DocumentVisibility; allowedUserIds?: string[] }
  ) => patch<CareDocument>(`/api/circles/${circleId}/documents/${docId}`, changes),
  deleteDocument: (circleId: string, docId: string) => del(`/api/circles/${circleId}/documents/${docId}`),
  getActivity: (circleId: string, before?: string) =>
    request<{ items: ActivityItem[]; next: string | null }>(
      `/api/circles/${circleId}/activity${before ? `?before=${encodeURIComponent(before)}` : ""}`
    ),
  getConsent: (circleId: string) => request<ConsentRecord[]>(`/api/circles/${circleId}/consent`),
  getPreferences: () => request<Preferences>("/api/me/preferences"),
  updatePreferences: (changes: Partial<Preferences>) => patch<Preferences>("/api/me/preferences", changes),
  exportData: () => request<Record<string, unknown>>("/api/me/export"),
  stopRepeating: (circleId: string, shiftId: string, from: "this" | "after") =>
    post<CareShift>(`/api/circles/${circleId}/shifts/${shiftId}/stop-repeating`, { from }),
  getTask: (circleId: string, shiftId: string) =>
    request<{ shift: CareShift; events: TaskEvent[] }>(`/api/circles/${circleId}/shifts/${shiftId}`),
  taskAction: (circleId: string, shift: CareShift, action: TaskAction, extra: TaskActionExtra = {}) => {
    const r = taskActionRequest(circleId, shift, action, extra);
    return post<CareShift>(r.path, r.body);
  },
  waitForChanges: (circleId: string, since: number, wait: number, signal?: AbortSignal) =>
    request<{ seq: number; changed: boolean }>(`/api/circles/${circleId}/changes?since=${since}&wait=${wait}`, { signal }),
  addTaskNote: (circleId: string, shiftId: string, message: string) =>
    post<TaskEvent>(`/api/circles/${circleId}/shifts/${shiftId}/notes`, { message }),
  deleteShift: (circleId: string, shiftId: string) => del(`/api/circles/${circleId}/shifts/${shiftId}`),

  createHandoff: (circleId: string, summary: string, mood: HandoffMood = "GOOD") =>
    post<HandoffNote>(`/api/circles/${circleId}/handoffs`, { summary, mood }),
  askForHelp: (circleId: string, message?: string) => post<HandoffNote>(`/api/circles/${circleId}/help`, { message }),
};
