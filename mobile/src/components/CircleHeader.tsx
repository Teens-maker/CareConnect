import { ReactNode, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { getSession } from "../lib/api";
import { COLORS, FONTS, RADIUS, SPACE } from "../lib/theme";
import { Avatar } from "./ui";

/** The signed-in person's name, for their own avatar in the header. */
function useMyName() {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    getSession().then((s) => setName(s.user?.name ?? null));
  }, []);
  return name;
}

/**
 * Top of every tab. Left: who this circle is for ("Caring for Gogo Nomsa"), which also
 * switches circles. Right: your own avatar, which opens your account. Keeping the two
 * apart makes it clear the app belongs to you, not to the person being cared for.
 */
export function CircleHeader({
  recipientName,
  circleId,
  right,
}: {
  recipientName?: string;
  circleId?: string;
  right?: ReactNode;
}) {
  const me = useMyName();
  return (
    <View style={styles.header}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Caring for ${recipientName ?? "nobody yet"}. Switch or join a circle`}
        onPress={() => router.push("/switch-circle")}
        style={({ pressed }) => [styles.switcher, pressed && { opacity: 0.7 }]}
      >
        <Avatar name={recipientName} seed={circleId} size={36} />
        <View style={{ flexShrink: 1 }}>
          <Text style={styles.caption}>Caring for</Text>
          <View style={styles.nameRow}>
            <Text style={styles.name} numberOfLines={1}>
              {recipientName ?? "…"}
            </Text>
            <Ionicons name="chevron-down" size={16} color={COLORS.primary} />
          </View>
        </View>
      </Pressable>
      <View style={styles.right}>
        {right}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Your account${me ? `, ${me}` : ""}`}
          onPress={() => router.push("/account")}
          hitSlop={6}
          style={({ pressed }) => [styles.me, pressed && { opacity: 0.7 }]}
        >
          <Avatar name={me} seed={me} size={36} />
        </Pressable>
      </View>
    </View>
  );
}

/** A floating "Add task" button that sits above the tab bar. Pass it as a Screen footer. */
export function AddTaskButton({ date }: { date?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Add a task"
      onPress={() => router.push(date ? { pathname: "/add-shift", params: { date } } : "/add-shift")}
      style={({ pressed }) => [styles.fab, pressed && { backgroundColor: COLORS.primaryPressed, transform: [{ scale: 0.98 }] }]}
    >
      <Ionicons name="add" size={24} color={COLORS.onPrimary} />
      <Text style={styles.fabText}>Add task</Text>
    </Pressable>
  );
}

export function SyncStatus({ updatedAt, offline, syncing }: { updatedAt: Date | null; offline: boolean; syncing?: boolean }) {
  if (offline) {
    return (
      <View style={styles.sync} accessibilityLabel="Offline. Showing saved information.">
        <Ionicons name="cloud-offline-outline" size={16} color={COLORS.attentionText} />
        <Text style={[styles.syncText, { color: COLORS.attentionText, fontFamily: FONTS.semibold }]}>Offline</Text>
      </View>
    );
  }
  if (!updatedAt) return null;
  // Only worth saying when what is on screen is more than a minute old.
  if (syncing && Date.now() - updatedAt.getTime() > 60_000) {
    return (
      <View style={styles.sync} accessibilityLabel="Showing saved information while updating">
        <Ionicons name="sync-outline" size={16} color={COLORS.textMuted} />
        <Text style={styles.syncText}>Updating…</Text>
      </View>
    );
  }
  return (
    <View style={styles.sync}>
      <Ionicons name="checkmark" size={16} color={COLORS.done} />
      <Text style={styles.syncText}>
        Updated {updatedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm },
  switcher: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    minHeight: 44,
    paddingVertical: 4,
    paddingLeft: 4,
    paddingRight: SPACE.md,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surface,
    flexShrink: 1,
  },
  caption: { fontFamily: FONTS.semibold, fontSize: 11, lineHeight: 14, letterSpacing: 0.4, textTransform: "uppercase", color: COLORS.textMuted },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  name: { fontFamily: FONTS.bold, fontSize: 16, lineHeight: 20, color: COLORS.textPrimary, flexShrink: 1 },
  right: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
  me: { borderRadius: RADIUS.pill, borderWidth: 2, borderColor: COLORS.surface },
  fab: {
    position: "absolute",
    right: SPACE.xl,
    bottom: SPACE.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 56,
    paddingLeft: SPACE.lg,
    paddingRight: SPACE.xl,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.primary,
    borderWidth: 2,
    borderColor: COLORS.surface,
    shadowColor: "#3F1D66",
    shadowOpacity: 0.28,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  fabText: { fontFamily: FONTS.bold, fontSize: 16, color: COLORS.onPrimary },
  sync: { flexDirection: "row", alignItems: "center", gap: 6 },
  syncText: { fontFamily: FONTS.medium, fontSize: 13, color: COLORS.textSecondary },
});
