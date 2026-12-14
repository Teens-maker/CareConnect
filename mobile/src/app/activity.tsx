import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { ActivityItem, api, getActiveCircleId, getSession } from "../lib/api";
import { errorText } from "../lib/actions";
import { firstName } from "../lib/tasks";
import { COLORS, FONTS, formatDay, formatTime, RADIUS, SPACE, TYPE } from "../lib/theme";
import { Banner, Button } from "../components/ui";

const TASK_TEXT: Record<string, (i: ActivityItem) => string> = {
  CREATED: () => "added",
  ASKED: (i) => `asked ${i.message ?? "someone"} to do`,
  ACCEPTED: () => "accepted",
  DECLINED: () => "can't do",
  CLAIMED: () => "took on",
  RELEASED: () => "handed back",
  COMPLETED: (i) => (i.message?.startsWith("Not done") ? "recorded as not done:" : "finished"),
  REOPENED: () => "reopened",
  REMINDED: () => "sent a reminder about",
  NOTE: (i) => `commented “${i.message}” on`,
  EXPIRED: () => "didn't answer in time on",
  CANCELLED: () => "cancelled",
  ACKNOWLEDGED: () => "saw the reminder for",
  AMENDED: () => "added a correction to",
  EDITED: () => "changed",
  OVERDUE_ALERT: () => "had an overdue alert for",
};

const MOOD_TEXT: Record<string, string> = { GOOD: "doing well", FAIR: "fair or tired", NEEDS_ATTENTION: "needs attention" };

/**
 * Everything that changed in the circle, newest first: who did what to which task,
 * care updates and documents. Members comment on tasks rather than in a chat.
 */
export default function ActivityScreen() {
  const [circleId, setCircleId] = useState<string | null>(null);
  const [items, setItems] = useState<ActivityItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [meId, setMeId] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [more, setMore] = useState(false);

  const load = useCallback(async () => {
    try {
      const [cid, session] = await Promise.all([getActiveCircleId(), getSession()]);
      if (!cid) return;
      setCircleId(cid);
      setMeId(session.user?.id);
      const page = await api.getActivity(cid);
      setItems(page.items);
      setNext(page.next);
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

  async function loadMore() {
    if (!next || !circleId) return;
    setMore(true);
    try {
      const page = await api.getActivity(circleId, next);
      setItems((cur) => [...(cur ?? []), ...page.items.filter((i) => !(cur ?? []).some((c) => c.id === i.id))]);
      setNext(page.next);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setMore(false);
    }
  }

  if (!items) {
    return (
      <SafeAreaView style={styles.center} edges={["bottom"]}>
        {error ? <Banner tone="attention" text={error} /> : <ActivityIndicator color={COLORS.primary} />}
      </SafeAreaView>
    );
  }

  const who = (a: { id: string; name: string }) => (a.id === meId ? "You" : firstName(a.name));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }} edges={["bottom"]}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => (setRefreshing(true), load())} />}
      >
        {error && <Banner tone="attention" text={error} />}
        {items.length === 0 && <Text style={TYPE.meta}>Nothing has happened in this circle yet.</Text>}
        {items.map((i, n) => {
          const day = formatDay(new Date(i.createdAt));
          const newDay = n === 0 || formatDay(new Date(items[n - 1].createdAt)) !== day;
          let icon: React.ComponentProps<typeof Ionicons>["name"] = "ellipse";
          let line: React.ReactNode = null;
          let go: (() => void) | undefined;
          if (i.kind === "task" && i.task) {
            icon = i.type === "COMPLETED" ? "checkmark-circle-outline" : i.type === "NOTE" ? "chatbubble-outline" : "list-outline";
            line = (
              <>
                <Text style={styles.strong}>{who(i.actor)}</Text> {(TASK_TEXT[i.type] ?? (() => "updated"))(i)}{" "}
                <Text style={styles.strong}>{i.task.title}</Text>
              </>
            );
            go = () => router.push({ pathname: "/task/[id]", params: { id: i.task!.id } });
          } else if (i.kind === "update") {
            icon = i.type === "NEEDS_ATTENTION" ? "alert-circle-outline" : "chatbubbles-outline";
            line = (
              <>
                <Text style={styles.strong}>{who(i.actor)}</Text> posted an update{MOOD_TEXT[i.type] ? ` (${MOOD_TEXT[i.type]})` : ""}: “{i.message}”
              </>
            );
            go = () => router.push("/care-log");
          } else if (i.kind === "document" && i.document) {
            icon = "document-outline";
            line = (
              <>
                <Text style={styles.strong}>{who(i.actor)}</Text> {i.type === "ADDED" ? "added" : "replaced"} the document{" "}
                <Text style={styles.strong}>{i.document.title}</Text>
              </>
            );
            go = () => router.push("/documents");
          }
          return (
            <View key={i.id}>
              {newDay && <Text style={[TYPE.section, { marginTop: n === 0 ? 0 : SPACE.lg, marginBottom: SPACE.sm }]}>{day}</Text>}
              <Pressable
                accessibilityRole={go ? "button" : undefined}
                onPress={go}
                style={({ pressed }) => [styles.item, pressed && { backgroundColor: COLORS.primarySoft }]}
              >
                <Ionicons name={icon} size={20} color={i.type === "NEEDS_ATTENTION" || i.type === "OVERDUE_ALERT" ? COLORS.attentionText : COLORS.primary} />
                <View style={{ flex: 1 }}>
                  <Text style={TYPE.body}>{line}</Text>
                  <Text style={TYPE.meta}>{formatTime(i.createdAt)}</Text>
                </View>
              </Pressable>
            </View>
          );
        })}
        {next && <Button label="Show earlier" variant="secondary" onPress={loadMore} loading={more} />}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: SPACE.xl, backgroundColor: COLORS.canvas },
  content: { padding: SPACE.xl, gap: SPACE.xs, paddingBottom: 48 },
  item: { flexDirection: "row", gap: SPACE.md, padding: SPACE.md, borderRadius: RADIUS.md, backgroundColor: COLORS.surface },
  strong: { fontFamily: FONTS.bold },
});
