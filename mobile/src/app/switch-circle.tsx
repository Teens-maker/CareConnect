import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api, ApiError, CareCircleSummary, getActiveCircleId, setActiveCircleId } from "../lib/api";
import { COLORS, RADIUS, roleMeta, SPACE, TOUCH, TYPE } from "../lib/theme";
import { Avatar, Banner, Button, Pill } from "../components/ui";

export default function SwitchCircleScreen() {
  const [circles, setCircles] = useState<CareCircleSummary[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        setActiveId(await getActiveCircleId());
        setCircles(await api.listCircles());
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Couldn't load your circles.");
      }
    })();
  }, []);

  async function choose(id: string) {
    await setActiveCircleId(id);
    router.back();
  }

  return (
    <ScrollView style={{ backgroundColor: COLORS.canvas }} contentContainerStyle={styles.content}>
      {error && <Banner tone="attention" text={error} />}
      {!circles && !error && <ActivityIndicator color={COLORS.primary} style={{ marginTop: SPACE.xl }} />}
      {circles?.map((c) => {
        const active = c.id === activeId;
        const meta = roleMeta(c.role);
        return (
          <Pressable
            key={c.id}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${c.careRecipientName}, ${c.name}, you are ${meta.label}`}
            onPress={() => choose(c.id)}
            style={[styles.row, active && styles.rowActive]}
          >
            <Avatar name={c.careRecipientName} seed={c.id} size={44} />
            <View style={{ flex: 1 }}>
              <Text style={TYPE.bodyStrong}>{c.careRecipientName}</Text>
              <Text style={TYPE.meta}>{c.name}</Text>
            </View>
            <Pill label={meta.label} color={meta.color} bg={meta.bg} />
            {active && <Ionicons name="checkmark-circle" size={22} color={COLORS.primary} />}
          </Pressable>
        );
      })}
      <Button
        label="Start or join another circle"
        icon="add"
        variant="secondary"
        onPress={() => {
          router.back();
          router.push("/circle-setup");
        }}
        style={{ marginTop: SPACE.md }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: SPACE.xl, gap: SPACE.sm },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
    minHeight: TOUCH + 20,
    paddingHorizontal: SPACE.lg,
    borderRadius: RADIUS.lg,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  rowActive: { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft },
});
