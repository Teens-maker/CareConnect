import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { discardChange, flushPendingChanges, onPendingChanges, QueuedChange, retryChange } from "../lib/queue";
import { COLORS, FONTS, RADIUS, SPACE, TYPE } from "../lib/theme";
import { Button } from "./ui";

/**
 * Changes made on this phone that the server hasn't confirmed yet. Shown wherever they
 * matter, labelled "not yet synced", never "saved". A refused change explains why and
 * lets the person open the task to decide again, or discard it.
 */
export function PendingChanges({ shiftId, onSent }: { shiftId?: string; onSent?: () => void }) {
  const [changes, setChanges] = useState<QueuedChange[]>([]);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let previous = -1;
    return onPendingChanges((all) => {
      const mine = shiftId ? all.filter((c) => c.shiftId === shiftId) : all;
      // Something was confirmed: let the screen reload what it shows.
      if (previous > mine.length) onSent?.();
      previous = mine.length;
      setChanges(mine);
    });
  }, [shiftId, onSent]);

  if (changes.length === 0) return null;
  const waiting = changes.filter((c) => !c.error);
  const refused = changes.filter((c) => c.error);

  async function sendNow() {
    setSending(true);
    await flushPendingChanges();
    setSending(false);
  }

  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      {waiting.length > 0 && (
        <>
          <View style={styles.row}>
            <Ionicons name="cloud-upload-outline" size={20} color={COLORS.attentionText} />
            <Text style={[TYPE.bodyStrong, { flex: 1, color: COLORS.attentionText }]}>
              {waiting.length === 1 ? "1 change" : `${waiting.length} changes`} saved on this phone, not yet synced
            </Text>
          </View>
          {waiting.slice(0, 4).map((c) => (
            <Text key={c.id} style={TYPE.meta} numberOfLines={1}>
              · {c.label}
            </Text>
          ))}
          {waiting.length > 4 && <Text style={TYPE.meta}>and {waiting.length - 4} more</Text>}
          <Text style={TYPE.meta}>They'll send by themselves when you're back online. Others can't see them until then.</Text>
          <Button label="Try sending now" variant="quiet" icon="refresh" onPress={sendNow} loading={sending} />
        </>
      )}
      {refused.map((c) => (
        <View key={c.id} style={styles.refused}>
          <Text style={TYPE.bodyStrong}>Not sent: {c.label}</Text>
          <Text style={[TYPE.meta, { color: COLORS.attentionText }]}>{c.error}</Text>
          <View style={styles.actions}>
            {c.shiftId && c.error?.startsWith("Someone changed") ? (
              <Button
                label="Open the task"
                variant="quiet"
                onPress={() => {
                  discardChange(c.id);
                  if (c.shiftId !== shiftId) router.push({ pathname: "/task/[id]", params: { id: c.shiftId! } });
                }}
              />
            ) : (
              <Button label="Try again" variant="quiet" onPress={() => retryChange(c.id)} />
            )}
            <Button label="Discard" variant="quiet" onPress={() => discardChange(c.id)} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 6,
    padding: SPACE.lg,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.attention,
    backgroundColor: COLORS.attentionBg,
  },
  row: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  refused: { gap: 2, paddingTop: SPACE.sm, borderTopWidth: 1, borderTopColor: COLORS.border },
  actions: { flexDirection: "row", gap: SPACE.sm, marginLeft: -SPACE.sm },
  strong: { fontFamily: FONTS.bold },
});
