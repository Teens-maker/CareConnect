import AsyncStorage from "@react-native-async-storage/async-storage";

const API_URL = process.env.EXPO_PUBLIC_API_URL || "http://localhost:8000";

const TOKEN_KEY = "careconnect_jwt_token";
const USER_KEY = "careconnect_user";
const CIRCLE_KEY = "careconnect_active_circle_id";

export interface User {
  id: string;
  name: string;
  email: string;
}

export interface CareCircleSummary {
  id: string;
  name: string;
  careRecipientName: string;
  inviteCode: string;
  role: string;
}

export interface CareShift {
  id: string;
  title: string;
  category: string;
  scheduledAt: string;
  status: "SCHEDULED" | "COMPLETED" | "MISSED";
  notes?: string | null;
  assignee?: { id: string; name: string } | null;
}

export interface HandoffNote {
  id: string;
  summary: string;
  mood?: string | null;
  createdAt: string;
  author: { id: string; name: string };
}

export interface TodayResponse {
  currentUserRole: string;
  circle: {
    id: string;
    name: string;
    careRecipientName: string;
    inviteCode: string;
    members: { id: string; role: string; user: User }[];
    shifts: CareShift[];
    handoffNotes: HandoffNote[];
  };
}

export async function saveSession(token: string, user: User) {
  await AsyncStorage.multiSet([
    [TOKEN_KEY, token],
    [USER_KEY, JSON.stringify(user)],
  ]);
}

export async function getSession(): Promise<{ token: string | null; user: User | null }> {
  const [[, token], [, rawUser]] = await AsyncStorage.multiGet([TOKEN_KEY, USER_KEY]);
  return {
    token,
    user: rawUser ? (JSON.parse(rawUser) as User) : null,
  };
}

export async function clearSession() {
  await AsyncStorage.multiRemove([TOKEN_KEY, USER_KEY, CIRCLE_KEY]);
}

export async function setActiveCircleId(circleId: string) {
  await AsyncStorage.setItem(CIRCLE_KEY, circleId);
}

export async function getActiveCircleId(): Promise<string | null> {
  return AsyncStorage.getItem(CIRCLE_KEY);
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await AsyncStorage.getItem(TOKEN_KEY);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_URL}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  register: (name: string, email: string, password: string) =>
    request<{ token: string; user: User }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    }),

  login: (email: string, password: string) =>
    request<{ token: string; user: User }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  listCircles: () => request<CareCircleSummary[]>("/api/circles"),

  createCircle: (name: string, careRecipientName: string) =>
    request<CareCircleSummary>("/api/circles", {
      method: "POST",
      body: JSON.stringify({ name, careRecipientName }),
    }),

  joinCircle: (inviteCode: string) =>
    request<{ message: string; circle: CareCircleSummary }>("/api/circles/join", {
      method: "POST",
      body: JSON.stringify({ inviteCode }),
    }),

  getToday: (circleId: string) => request<TodayResponse>(`/api/circles/${circleId}/today`),

  createShift: (
    circleId: string,
    payload: { title: string; category?: string; scheduledAt: string; notes?: string }
  ) =>
    request<CareShift>(`/api/circles/${circleId}/shifts`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateShiftStatus: (
    circleId: string,
    shiftId: string,
    status: "SCHEDULED" | "COMPLETED" | "MISSED"
  ) =>
    request<CareShift>(`/api/circles/${circleId}/shifts/${shiftId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),

  createHandoff: (circleId: string, summary: string, mood = "GOOD") =>
    request<HandoffNote>(`/api/circles/${circleId}/handoffs`, {
      method: "POST",
      body: JSON.stringify({ summary, mood }),
    }),
};
