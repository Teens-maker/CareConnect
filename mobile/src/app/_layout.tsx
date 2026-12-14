import { useEffect } from "react";
import { Platform, AppState } from "react-native";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
  useFonts,
} from "@expo-google-fonts/plus-jakarta-sans";
import { COLORS, FONTS } from "../lib/theme";
import { ToastProvider } from "../components/Toast";
import { listenForTaps } from "../lib/notifications";
import { flushPendingChanges, pendingChanges } from "../lib/queue";

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });

  // Open the right screen when someone taps a notification.
  useEffect(() => (Platform.OS === "web" ? undefined : listenForTaps()), []);
  // Send changes made offline: at start, whenever the app comes back to the front, and every 20 s.
  useEffect(() => {
    flushPendingChanges();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") flushPendingChanges();
    });
    const timer = setInterval(() => {
      pendingChanges().then((all) => {
        if (all.some((c) => !c.error)) flushPendingChanges();
      });
    }, 20_000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, []);

  // Wait for the font so text doesn't jump; if it fails, carry on with the system font.
  if (!fontsLoaded && !fontError) return null;

  return (
    <SafeAreaProvider>
      <ToastProvider>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: COLORS.canvas },
          headerTintColor: COLORS.primary,
          headerTitleStyle: { fontFamily: FONTS.bold, color: COLORS.textPrimary },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: COLORS.canvas },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="auth" options={{ headerShown: false }} />
        <Stack.Screen name="circle-setup" options={{ title: "Care circle" }} />
        <Stack.Screen name="add-shift" options={{ title: "New task", presentation: "modal" }} />
        <Stack.Screen name="switch-circle" options={{ title: "Your care circles", presentation: "modal" }} />
        <Stack.Screen name="care-log" options={{ title: "Care log" }} />
        <Stack.Screen name="shopping" options={{ title: "Shopping list" }} />
        <Stack.Screen name="documents" options={{ title: "Documents" }} />
        <Stack.Screen name="activity" options={{ title: "Activity" }} />
        <Stack.Screen name="task/[id]" options={{ title: "Task" }} />
        <Stack.Screen name="for-me" options={{ headerShown: false }} />
        <Stack.Screen name="account" options={{ title: "Your account" }} />
        <Stack.Screen name="reset-password" options={{ title: "Reset password" }} />
        <Stack.Screen name="join" options={{ headerShown: false }} />
      </Stack>
      </ToastProvider>
    </SafeAreaProvider>
  );
}
