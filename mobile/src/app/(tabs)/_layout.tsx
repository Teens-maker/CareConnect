import { Tabs } from "expo-router";
import { View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { COLORS, FONTS } from "../../lib/theme";

type IconName = keyof typeof Ionicons.glyphMap;

function TabIcon({ name, focused, color }: { name: IconName; focused: boolean; color: string }) {
  return (
    <View
      style={{
        paddingHorizontal: 16,
        paddingVertical: 4,
        borderRadius: 999,
        backgroundColor: focused ? COLORS.primarySoft : "transparent",
      }}
    >
      <Ionicons name={name} size={22} color={color} />
    </View>
  );
}

const TABS: { name: string; title: string; icon: IconName; iconActive: IconName }[] = [
  { name: "index", title: "Today", icon: "home-outline", iconActive: "home" },
  { name: "plan", title: "Plan", icon: "calendar-outline", iconActive: "calendar" },
  { name: "tasks", title: "Tasks", icon: "checkbox-outline", iconActive: "checkbox" },
  { name: "circle", title: "Circle", icon: "people-outline", iconActive: "people" },
  { name: "more", title: "More", icon: "ellipsis-horizontal", iconActive: "ellipsis-horizontal" },
];

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: COLORS.primary,
        tabBarInactiveTintColor: COLORS.textSecondary,
        tabBarStyle: {
          backgroundColor: COLORS.surface,
          borderTopColor: COLORS.border,
          height: 68,
          paddingTop: 6,
          paddingBottom: 10,
        },
        tabBarLabelStyle: { fontFamily: FONTS.semibold, fontSize: 12 },
      }}
    >
      {TABS.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{
            title: t.title,
            tabBarIcon: ({ color, focused }) => (
              <TabIcon name={focused ? t.iconActive : t.icon} focused={focused} color={String(color)} />
            ),
          }}
        />
      ))}
    </Tabs>
  );
}
