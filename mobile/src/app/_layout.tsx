import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";

export default function RootLayout() {
  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: "#F8FAFC" },
          headerTintColor: "#0F172A",
          headerTitleStyle: { fontWeight: "700" },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="auth" options={{ title: "Sign In", headerShown: false }} />
        <Stack.Screen name="circle-setup" options={{ title: "Care Circle Setup" }} />
        <Stack.Screen
          name="add-shift"
          options={{
            title: "Schedule Responsibility",
            presentation: "modal",
          }}
        />
      </Stack>
    </>
  );
}