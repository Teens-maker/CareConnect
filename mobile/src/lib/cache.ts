import AsyncStorage from "@react-native-async-storage/async-storage";
import type { TodayResponse } from "./api";

/**
 * Keeps the last circle data this phone loaded, so the app opens straight onto it
 * while fresh data loads in the background. Only the signed-in person's own view is
 * kept, and it's wiped on sign-out or when they lose access to a circle.
 */
const PREFIX = "careconnect_cache_";
const memory = new Map<string, { data: TodayResponse; at: number }>();

export async function readCircleCache(circleId: string) {
  const hit = memory.get(circleId);
  if (hit) return hit;
  try {
    const raw = await AsyncStorage.getItem(PREFIX + circleId);
    if (!raw) return null;
    const saved = JSON.parse(raw) as { data: TodayResponse; at: number };
    memory.set(circleId, saved);
    return saved;
  } catch {
    return null;
  }
}

export async function writeCircleCache(circleId: string, data: TodayResponse) {
  const entry = { data, at: Date.now() };
  memory.set(circleId, entry);
  try {
    await AsyncStorage.setItem(PREFIX + circleId, JSON.stringify(entry));
  } catch {
    // A full disk only means the next launch waits for the network.
  }
}

export async function forgetCircleCache(circleId?: string) {
  if (circleId) {
    memory.delete(circleId);
    await AsyncStorage.removeItem(PREFIX + circleId).catch(() => {});
    return;
  }
  memory.clear();
  const keys = (await AsyncStorage.getAllKeys().catch(() => [] as readonly string[])).filter((k) => k.startsWith(PREFIX));
  if (keys.length) await AsyncStorage.multiRemove(keys).catch(() => {});
}
