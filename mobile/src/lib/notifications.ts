import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { Platform } from "react-native";
import { api, setActiveCircleId } from "./api";

const TOKEN_KEY = "careconnect_push_token";
const ASKED_KEY = "careconnect_push_prompt_dismissed";

// Show notifications even while the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export type PushState = "on" | "off" | "ask" | "unsupported";

/** Whether to offer the "turn on notifications" card. */
export async function pushState(): Promise<PushState> {
  if (Platform.OS === "web" || !Device.isDevice) return "unsupported";
  const { status } = await Notifications.getPermissionsAsync();
  if (status === "granted") return "on";
  if (status === "denied") return "off";
  return (await AsyncStorage.getItem(ASKED_KEY)) ? "off" : "ask";
}

export async function dismissPushPrompt() {
  await AsyncStorage.setItem(ASKED_KEY, "1");
}

/**
 * Asks for permission (if needed), gets this phone's Expo push token and saves it to the API.
 * Returns a message to show if it couldn't be turned on.
 */
export async function enablePush(askIfNeeded = true): Promise<string | null> {
  if (Platform.OS === "web" || !Device.isDevice) return "Notifications only work on a real phone.";
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", {
      name: "Updates",
      importance: Notifications.AndroidImportance.DEFAULT,
    });
    await Notifications.setNotificationChannelAsync("urgent", {
      name: "Help requests",
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 400, 200, 400],
    });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== "granted" && askIfNeeded) status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== "granted") {
    await dismissPushPrompt();
    return "Notifications are off. You can turn them on in your phone's settings for CareConnect.";
  }
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  try {
    const { data } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    await api.savePushToken(data, Platform.OS);
    await AsyncStorage.setItem(TOKEN_KEY, data);
    return null;
  } catch {
    return "Notifications need the installed CareConnect app (not Expo Go) with an EAS project ID set.";
  }
}

/** Stops notifications to this phone, e.g. when signing out. Never throws. */
export async function disablePush() {
  const token = await AsyncStorage.getItem(TOKEN_KEY);
  if (!token) return;
  await api.deletePushToken(token).catch(() => undefined);
  await AsyncStorage.removeItem(TOKEN_KEY);
}

/** Opens the right screen when someone taps a notification. */
export async function openFromNotification(data: Record<string, unknown> | undefined) {
  if (!data) return;
  if (typeof data.circleId === "string") await setActiveCircleId(data.circleId);
  if (data.screen === "task" && typeof data.shiftId === "string") {
    router.push({ pathname: "/task/[id]", params: { id: data.shiftId } });
  } else if (data.screen === "care-log") {
    router.push("/care-log");
  } else if (data.screen === "circle") {
    router.push("/(tabs)/circle");
  }
}

export function listenForTaps() {
  Notifications.getLastNotificationResponseAsync().then((r) => {
    if (r) openFromNotification(r.notification.request.content.data as Record<string, unknown>);
  });
  const sub = Notifications.addNotificationResponseReceivedListener((r) =>
    openFromNotification(r.notification.request.content.data as Record<string, unknown>)
  );
  return () => sub.remove();
}
