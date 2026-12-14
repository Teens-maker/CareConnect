import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { api, ApiError, CircleRole, getActiveCircleId, getSession, ShoppingItem } from "../lib/api";
import { errorText, notify, SAVED_HERE } from "../lib/actions";
import { changeOrQueue } from "../lib/queue";
import { ago, firstName } from "../lib/tasks";
import { COLORS, FONTS, RADIUS, SPACE, TOUCH, TYPE } from "../lib/theme";
import { useToast } from "../components/Toast";
import { Banner, Button, IconButton } from "../components/ui";

/**
 * The circle's shared shopping list. Anyone can add; each person's additions are kept
 * separately so nothing is overwritten. "I'll buy it" shows who is on it, and ticking
 * an item records who bought it.
 */
export default function ShoppingScreen() {
  const toast = useToast();
  const [circleId, setCircleId] = useState<string | null>(null);
  const [items, setItems] = useState<ShoppingItem[] | null>(null);
  const [meId, setMeId] = useState<string | undefined>();
  const [role, setRole] = useState<CircleRole | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  const [more, setMore] = useState(false);
  const [adding, setAdding] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [cid, session] = await Promise.all([getActiveCircleId(), getSession()]);
      if (!cid) return;
      setCircleId(cid);
      setMeId(session.user?.id);
      const [list, today] = await Promise.all([api.getShopping(cid), api.getToday(cid)]);
      setItems(list);
      setRole(today.currentUserRole);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const canEdit = !!role && role !== "VIEWER";

  async function add() {
    if (!name.trim() || !circleId) return;
    setAdding(true);
    try {
      const sent = await changeOrQueue({
        circleId,
        method: "POST",
        path: `/api/circles/${circleId}/shopping`,
        body: { name: name.trim(), quantity: quantity.trim() || undefined, note: note.trim() || undefined },
        label: `Add “${name.trim()}” to the shopping list`,
      });
      if (!sent) toast(SAVED_HERE);
      setName("");
      setQuantity("");
      setNote("");
      setMore(false);
      load();
    } catch (err) {
      notify("Couldn't add it", errorText(err));
    } finally {
      setAdding(false);
    }
  }

  async function act(item: ShoppingItem, action: "claim" | "unclaim" | "bought" | "unbought") {
    try {
      const sent = await changeOrQueue({
        circleId: circleId!,
        method: "POST",
        path: `/api/circles/${circleId}/shopping/${item.id}/actions`,
        body: { action, expectedRevision: item.revision },
        label: `${action === "bought" ? "Mark bought" : action === "unbought" ? "Mark not bought" : action === "claim" ? "I'll buy" : "Stop buying"}: ${item.name}`,
      });
      if (!sent) return toast(SAVED_HERE);
      if (action === "bought") toast(`${item.name} bought.`, { actionLabel: "Undo", onAction: () => act({ ...item, revision: item.revision + 1 }, "unbought") });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) toast(`${err.message}. Showing the latest.`);
      else notify("Couldn't update the list", errorText(err));
    } finally {
      load();
    }
  }

  async function remove(item: ShoppingItem) {
    try {
      await api.removeShoppingItem(circleId!, item.id);
      toast(`${item.name} removed.`);
    } catch (err) {
      notify("Couldn't remove it", errorText(err));
    } finally {
      load();
    }
  }

  if (!items) {
    return (
      <SafeAreaView style={styles.center} edges={["bottom"]}>
        {error ? <Banner tone="attention" text={error} /> : <ActivityIndicator color={COLORS.primary} />}
      </SafeAreaView>
    );
  }

  const toBuy = items.filter((i) => !i.boughtAt);
  const bought = items.filter((i) => i.boughtAt);

  const row = (item: ShoppingItem, last: boolean) => {
    const isBought = !!item.boughtAt;
    const mineToBuy = item.purchaser?.id === meId;
    const canRemove = role === "COORDINATOR" || item.addedBy?.id === meId;
    const who = (p: { id: string; name: string } | null) => (p?.id === meId ? "you" : firstName(p?.name));
    const status = isBought
      ? `Bought by ${who(item.boughtBy)} ${ago(item.boughtAt)}`
      : item.purchaser
        ? `${mineToBuy ? "You're" : `${firstName(item.purchaser.name)} is`} buying this`
        : "Nobody has said they'll buy it";
    return (
      <View key={item.id} style={[styles.row, !last && styles.divider]}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: isBought, disabled: !canEdit }}
          accessibilityLabel={`${item.name}, ${isBought ? "bought" : "not bought"}`}
          disabled={!canEdit}
          onPress={() => act(item, isBought ? "unbought" : "bought")}
          style={styles.checkHit}
        >
          <View style={[styles.check, isBought && styles.checkDone]}>
            {isBought && <Ionicons name="checkmark" size={18} color={COLORS.onPrimary} />}
          </View>
        </Pressable>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[TYPE.bodyStrong, isBought && styles.boughtText]}>
            {item.name}
            {item.quantity ? <Text style={{ fontFamily: FONTS.regular, color: COLORS.textSecondary }}> · {item.quantity}</Text> : null}
          </Text>
          {!!item.note && <Text style={TYPE.meta}>{item.note}</Text>}
          <Text style={[styles.status, !isBought && !item.purchaser && { color: COLORS.attentionText }]}>{status}</Text>
          {canEdit && !isBought && (
            <View style={styles.actions}>
              {!item.purchaser && <Button label="I'll buy it" variant="quiet" onPress={() => act(item, "claim")} />}
              {mineToBuy && <Button label="I can't any more" variant="quiet" onPress={() => act(item, "unclaim")} />}
            </View>
          )}
        </View>
        {canRemove && <IconButton icon="close" label={`Remove ${item.name}`} onPress={() => remove(item)} />}
      </View>
    );
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }} edges={["bottom"]}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => (setRefreshing(true), load())} />}
      >
        {error && <Banner tone="attention" text={error} />}
        {canEdit && (
          <View style={styles.addCard}>
            <View style={styles.addRow}>
              <TextInput
                accessibilityLabel="Item to add"
                style={[styles.input, { flex: 1 }]}
                value={name}
                onChangeText={setName}
                placeholder="Add something, e.g. bread"
                placeholderTextColor={COLORS.textMuted}
                maxLength={120}
                onSubmitEditing={add}
                returnKeyType="done"
              />
              <IconButton icon="add" label="Add to the list" tone="primary" onPress={add} />
            </View>
            {more ? (
              <View style={styles.addRow}>
                <TextInput
                  accessibilityLabel="How many"
                  style={[styles.input, { width: 110 }]}
                  value={quantity}
                  onChangeText={setQuantity}
                  placeholder="How many"
                  placeholderTextColor={COLORS.textMuted}
                  maxLength={40}
                />
                <TextInput
                  accessibilityLabel="Note or budget"
                  style={[styles.input, { flex: 1 }]}
                  value={note}
                  onChangeText={setNote}
                  placeholder="Note or budget, e.g. max R60"
                  placeholderTextColor={COLORS.textMuted}
                  maxLength={200}
                />
              </View>
            ) : (
              <Button label="Add how many, or a budget" variant="quiet" icon="options-outline" onPress={() => setMore(true)} />
            )}
            {adding && <ActivityIndicator color={COLORS.primary} />}
          </View>
        )}

        <Text style={[TYPE.section, { marginTop: SPACE.md }]}>To buy {toBuy.length ? `(${toBuy.length})` : ""}</Text>
        {toBuy.length ? (
          <View style={styles.card}>{toBuy.map((i, n) => row(i, n === toBuy.length - 1))}</View>
        ) : (
          <Text style={TYPE.meta}>Nothing on the list. Anyone in the circle can add things.</Text>
        )}

        {bought.length > 0 && (
          <>
            <Text style={[TYPE.section, { marginTop: SPACE.md }]}>Bought this week</Text>
            <View style={styles.card}>{bought.map((i, n) => row(i, n === bought.length - 1))}</View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: SPACE.xl, backgroundColor: COLORS.canvas },
  content: { padding: SPACE.xl, gap: SPACE.sm, paddingBottom: 48 },
  addCard: {
    gap: SPACE.sm,
    padding: SPACE.md,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  addRow: { flexDirection: "row", gap: SPACE.sm, alignItems: "center" },
  input: {
    minHeight: TOUCH,
    paddingHorizontal: SPACE.md + 2,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surface,
    fontFamily: FONTS.regular,
    fontSize: 16,
    color: COLORS.textPrimary,
  },
  card: { borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface, paddingHorizontal: SPACE.sm },
  row: { flexDirection: "row", alignItems: "flex-start", paddingVertical: SPACE.md, gap: SPACE.xs },
  divider: { borderBottomWidth: 1, borderBottomColor: COLORS.divider },
  checkHit: { width: TOUCH, minHeight: TOUCH, alignItems: "center", paddingTop: 2 },
  check: {
    width: 26,
    height: 26,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: COLORS.borderStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  checkDone: { backgroundColor: COLORS.done, borderColor: COLORS.done },
  boughtText: { color: COLORS.textSecondary, textDecorationLine: "line-through" },
  status: { fontFamily: FONTS.semibold, fontSize: 13, color: COLORS.textSecondary },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm, marginLeft: -SPACE.sm },
});
