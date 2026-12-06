import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useFocusEffect } from "expo-router";
import { api, getActiveCircleId, HandoffMood, TodayResponse } from "../../lib/api";

const MOODS: { key: HandoffMood; label: string; color: string; bg: string }[] = [
  { key: "GOOD", label: "Doing Well", color: "#15803D", bg: "#DCFCE7" },
  { key: "FAIR", label: "Fair / Tired", color: "#B45309", bg: "#FEF3C7" },
  { key: "NEEDS_ATTENTION", label: "Needs Attention", color: "#B91C1C", bg: "#FEE2E2" },
];

export default function HandoffsTabScreen() {
  const [data, setData] = useState<TodayResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [summary, setSummary] = useState("");
  const [selectedMood, setSelectedMood] = useState<HandoffMood>("GOOD");
  const [submitting, setSubmitting] = useState(false);

  const loadNotes = useCallback(async () => {
    try {
      const circleId = await getActiveCircleId();
      if (!circleId) return;
      const today = await api.getToday(circleId);
      setData(today);
    } catch (err: any) {
      Alert.alert("Error", err.message || "Could not load handoff notes");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadNotes();
    }, [loadNotes])
  );

  async function handlePost() {
    if (!data || !summary.trim()) return;
    setSubmitting(true);
    try {
      await api.createHandoff(data.circle.id, summary.trim(), selectedMood);
      setSummary("");
      await loadNotes();
    } catch (err: any) {
      Alert.alert("Error", err.message || "Could not post handoff note");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator size="large" color="#0F172A" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadNotes();
            }}
          />
        }
      >
        <View style={styles.composerCard}>
          <Text style={styles.composerTitle}>Log Shift Handoff Update</Text>
          <View style={styles.pillRow}>
            {MOODS.map((m) => {
              const active = selectedMood === m.key;
              return (
                <Pressable
                  key={m.key}
                  onPress={() => setSelectedMood(m.key)}
                  style={[
                    styles.pill,
                    active ? { backgroundColor: m.bg, borderColor: m.color } : styles.pillInactive,
                  ]}
                >
                  <Text style={[styles.pillText, { color: active ? m.color : "#475569" }]}>
                    {m.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <TextInput
            style={styles.input}
            placeholder="Share vitals, meals, mood, or reminders for the next family member..."
            value={summary}
            onChangeText={setSummary}
            multiline
          />

          <Pressable style={styles.postBtn} onPress={handlePost} disabled={submitting}>
            <Text style={styles.postBtnText}>{submitting ? "Posting..." : "Post Update"}</Text>
          </Pressable>
        </View>

        <Text style={styles.sectionTitle}>Recent Family Logs</Text>
        {data?.circle.handoffNotes.map((note) => {
          const moodMeta = MOODS.find((m) => m.key === note.mood) || MOODS[0];
          return (
            <View key={note.id} style={styles.card}>
              <View style={styles.cardTop}>
                <Text style={styles.cardAuthor}>
                  {note.author.name} •{" "}
                  {new Date(note.createdAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </Text>
                <View style={[styles.badge, { backgroundColor: moodMeta.bg }]}>
                  <Text style={[styles.badgeText, { color: moodMeta.color }]}>{moodMeta.label}</Text>
                </View>
              </View>
              <Text style={styles.cardBody}>{note.summary}</Text>
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "#F1F5F9" },
  container: { flex: 1, backgroundColor: "#F1F5F9" },
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  composerCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    gap: 10,
  },
  composerTitle: { color: "#0F172A", fontSize: 16, fontWeight: "700" },
  pillRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  pillInactive: { backgroundColor: "#F8FAFC", borderColor: "#CBD5E1" },
  pillText: { fontSize: 12, fontWeight: "700" },
  input: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 10,
    padding: 12,
    minHeight: 74,
    textAlignVertical: "top",
    fontSize: 14,
    color: "#0F172A",
  },
  postBtn: {
    backgroundColor: "#0F172A",
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: "center",
  },
  postBtnText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  sectionTitle: { color: "#334155", fontSize: 15, fontWeight: "700", marginTop: 4 },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    gap: 6,
  },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  cardAuthor: { color: "#64748B", fontSize: 12, fontWeight: "600" },
  badge: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  badgeText: { fontSize: 11, fontWeight: "700" },
  cardBody: { color: "#0F172A", fontSize: 14, lineHeight: 20 },
});