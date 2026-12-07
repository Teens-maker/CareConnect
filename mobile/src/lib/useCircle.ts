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

/**
 * Loads the active care circle for a screen and reloads it whenever the screen
 * comes into focus. If a refresh fails, the last good data stays on screen and
 * `error` explains why, so the screen can say it may be out of date.
 */
export function useCircle() {
  const [data, setData] = useState<TodayResponse | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const busy = useRef(false);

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

      try {
        const today = await api.getToday(circleId);
        setData(today);
      } catch (err) {
        // The saved circle may have been left or deleted: fall back to the first one.
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          const circles = await api.listCircles();
          if (circles.length === 0) {
            router.replace("/circle-setup");
            return;
          }
          await setActiveCircleId(circles[0].id);
          setData(await api.getToday(circles[0].id));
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
    reload: load,
    refresh,
    role,
    canEdit: role !== undefined && role !== "VIEWER",
  };
}
