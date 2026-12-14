import AsyncStorage from "@react-native-async-storage/async-storage";
import { api, ApiError, sendChange } from "./api";

/**
 * Changes made with no signal are kept on this phone and sent later, in order.
 * Each change carries an Idempotency-Key from the start, so if the first attempt did
 * reach the server, sending it again can't do it twice. A change the server refuses
 * (someone else changed the task first, or the person left the circle) is kept with
 * its reason so they can open the task or discard it. Nothing is ever shown as
 * "saved" until the server confirms it.
 */
export type QueuedChange = {
  id: string;
  circleId: string;
  method: "POST" | "PATCH" | "PUT" | "DELETE";
  path: string;
  body: unknown;
  /** Plain words for the list, e.g. "Mark “Evening visit” done" */
  label: string;
  /** Task to open if the change is refused */
  shiftId?: string;
  createdAt: string;
  error?: string;
};

const KEY = "careconnect_pending_changes";
type Listener = (changes: QueuedChange[]) => void;
const listeners = new Set<Listener>();
let cache: QueuedChange[] | null = null;
let flushing: Promise<void> | null = null;

export const newChangeId = () => `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

async function load() {
  if (cache) return cache;
  try {
    cache = JSON.parse((await AsyncStorage.getItem(KEY)) ?? "[]") as QueuedChange[];
  } catch {
    cache = [];
  }
  return cache;
}

async function save(next: QueuedChange[]) {
  cache = next;
  await AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => undefined);
  listeners.forEach((l) => l(next));
}

export async function pendingChanges() {
  return [...(await load())];
}

export function onPendingChanges(listener: Listener) {
  listeners.add(listener);
  load().then(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function discardChange(id: string) {
  await save((await load()).filter((c) => c.id !== id));
}

export async function clearPendingChanges() {
  await save([]);
}

/**
 * Sends a change now. With no connection, keeps it for later and returns null;
 * the caller says "Saved on this phone, not yet synced".
 */
export async function changeOrQueue<T>(change: Omit<QueuedChange, "id" | "createdAt">): Promise<{ result: T } | null> {
  const id = newChangeId();
  try {
    return { result: await sendChange<T>(change.method, change.path, change.body, id) };
  } catch (err) {
    if (err instanceof ApiError && err.status === 0) {
      await save([...(await load()), { ...change, id, createdAt: new Date().toISOString() }]);
      return null;
    }
    throw err;
  }
}

/**
 * Sends waiting changes in the order they were made. Checks the person's circles first,
 * so a change for a circle they've been removed from is refused here, not sent.
 */
export function flushPendingChanges(): Promise<void> {
  if (flushing) return flushing;
  flushing = (async () => {
    const queue = await load();
    const waiting = queue.filter((c) => !c.error);
    if (waiting.length === 0) return;
    let circles: Set<string>;
    try {
      circles = new Set((await api.listCircles()).map((c) => c.id));
    } catch {
      return; // still offline, or signed out: try again later
    }
    for (const change of waiting) {
      if (!circles.has(change.circleId)) {
        await save((await load()).map((c) => (c.id === change.id ? { ...c, error: "You're no longer in this circle." } : c)));
        continue;
      }
      try {
        await sendChange(change.method, change.path, change.body, change.id);
        await save((await load()).filter((c) => c.id !== change.id));
      } catch (err) {
        if (err instanceof ApiError && err.status === 0) return; // lost signal again: stop, keep order
        const reason =
          err instanceof ApiError && err.status === 409
            ? "Someone changed this first. Open it to see the latest and decide again."
            : err instanceof ApiError
              ? err.message
              : "Couldn't send this change.";
        await save((await load()).map((c) => (c.id === change.id ? { ...c, error: reason } : c)));
      }
    }
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

/**
 * Sends a refused change again. It gets a new key: the server remembers the answer to the
 * old one. (A conflict won't go through this way; the person opens the task instead.)
 */
export async function retryChange(id: string) {
  await save((await load()).map((c) => (c.id === id ? { ...c, id: newChangeId(), error: undefined } : c)));
  return flushPendingChanges();
}
