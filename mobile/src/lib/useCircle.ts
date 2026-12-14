import { useCallback, useRef, useState } from "react";
import { router, useFocusEffect } from "expo-router";
import {
  api,
  ApiError,
  clearSession,
  getActiveCircleId,
  getSession,
  setActiveCircleId,
  TodayResponse,
  User,
} from "./api";
import { forgetCircleCache, readCircleCache, writeCircleCache } from "./cache";

/**
 * Loads the active care circle for a screen and reloads it whenever the screen
 * comes into focus. If a refresh fails, the last good data stays on screen and
 * `error` explains why, so the screen can say it may be out of date.
 *
 * On a cold start it shows the last saved copy straight away (`syncing` is true until
 * fresh data arrives), so the app never waits on the network to draw.
 */
export function useCircle() {
  const [data, setData] = useState<TodayResponse | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [syncing, setSyncing] = useState(false);
  const busy = useRef(false);
  const shown = useRef(false);

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const session = await getSession();
      if (!session.token) {
        router.replace("/auth");
        return;
      }
      setUser(session.user);

      let circleId = await getActiveCircleId();
      if (!circleId) {
        const circles = await api.listCircles();
        if (circles.length === 0) {
          router.replace("/circle-setup");
          return;
        }
        circleId = circles[0].id;
        await setActiveCircleId(circleId);
      }

      // Draw the saved copy first, then fetch.
      if (!shown.current) {
        const saved = await readCircleCache(circleId);
        if (saved) {
          shown.current = true;
          setData(saved.data);
          setUpdatedAt(new Date(saved.at));
          setLoading(false);
        }
      }
      setSyncing(true);

      try {
        const today = await api.getToday(circleId);
        setData(today);
        shown.current = true;
        writeCircleCache(circleId, today);
      } catch (err) {
        // The saved circle may have been left or deleted: fall back to the first one.
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          await forgetCircleCache(circleId);
          const circles = await api.listCircles();
          if (circles.length === 0) {
            router.replace("/circle-setup");
            return;
          }
          await setActiveCircleId(circles[0].id);
          const today = await api.getToday(circles[0].id);
          setData(today);
          writeCircleCache(circles[0].id, today);
        } else {
          throw err;
        }
      }
      setUpdatedAt(new Date());
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.isAuthError) {
        await clearSession();
        router.replace("/auth");
        return;
      }
      setError(err instanceof ApiError ? err : new ApiError(-1, "Something went wrong while loading."));
    } finally {
      busy.current = false;
      setSyncing(false);
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const refresh = useCallback(() => {
    setRefreshing(true);
    load();
  }, [load]);

  const role = data?.currentUserRole;
  return {
    data,
    user,
    loading,
    refreshing,
    error,
    updatedAt,
    syncing,
    reload: load,
    refresh,
    role,
    canEdit: role !== undefined && role !== "VIEWER",
  };
}
