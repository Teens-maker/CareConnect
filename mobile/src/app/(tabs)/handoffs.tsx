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
import { Ionicons } from "@expo/vector-icons";
import { api, getActiveCircleId, HandoffMood, TodayResponse } from "../../lib/api";
import { COLORS, getInitials, MOOD_META } from "../../lib/theme";

const MOOD_KEYS: HandoffMood[] = ["GOOD", "FAIR", "NEEDS_ATTENTION"];

export default function HandoffsTabScreen() {
  const [data, setData] = useState<TodayResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [summary, setSummary] = useState("");
  const [selectedMood, setSelectedMood] = useState<HandoffMood>("GOOD");
  const [moodFilter, setMoodFilter] = useState<"ALL" | HandoffMood>("ALL");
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
        <ActivityIndicator size="large" color={COLORS.primary} />
      </SafeAreaView>
    );
  }

  const filteredNotes = (data?.circle.handoffNotes || []).filter((n) =>
    moodFilter === "ALL" ? true : (n.mood || "GOOD") === moodFilter
  );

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
        {/* Shift Update Composer */}
        <View style={styles.composerCard}>
          <Text style={styles.composerTitle}>Log Shift Handoff Update</Text>
          <View style={styles.pillRow}>
            {MOOD_KEYS.map((key) => {
              const m = MOOD_META[key];
              const active = selectedMood === key;
              return (
                <Pressable
                  key={key}
                  onPress={() => setSelectedMood(key)}
                  style={[
                    styles.pill,
                    active ? { backgroundColor: m.bg, borderColor: m.color } : styles.pillInactive,
                  ]}
                >
                  <Ionicons name={m.icon} size={14} color={active ? m.color : COLORS.textSecondary} />
                  <Text style={[styles.pillText, { color: active ? m.color : COLORS.textSecondary }]}>
                    {m.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <TextInput
            style={styles.input}
            placeholder="Share vitals, meals, mood, or instructions for the next family member..."
            placeholderTextColor={COLORS.textMuted}
            value={summary}
            onChangeText={setSummary}
            multiline
          />

          <Pressable style={styles.postBtn} onPress={handlePost} disabled={submitting}>
            <Ionicons name="send" size={15} color="#FFFFFF" />
            <Text style={styles.postBtnText}>{submitting ? "Posting..." : "Post Care Update"}</Text>
          </Pressable>
        </View>

        {/* Filter Chips */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScroll}>
          <Pressable
            onPress={() => setMoodFilter("ALL")}
            style={[styles.filterChip, moodFilter === "ALL" && styles.filterChipActive]}
          >
            <Text style={[styles.filterText, moodFilter === "ALL" && styles.filterTextActive]}>
              All Logs ({data?.circle.handoffNotes.length || 0})
            </Text>
          </Pressable>
          {MOOD_KEYS.map((key) => {
            const m = MOOD_META[key];
            const active = moodFilter === key;
            return (
              <Pressable
                key={key}
                onPress={() => setMoodFilter(key)}
                style={[styles.filterChip, active && styles.filterChipActive]}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>{m.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Timeline Feed */}
        {filteredNotes.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText}>No handoff logs match this filter.</Text>
          </View>
        ) : (
          filteredNotes.map((note) => {
            const moodMeta = MOOD_META[note.mood || "GOOD"] || MOOD_META.GOOD;
            return (
              <View key={note.id} style={[styles.card, { borderLeftColor: moodMeta.color }]}>
                <View style={styles.cardTop}>
                  <View style={styles.authorGroup}>
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>{getInitials(note.author.name)}</Text>
                    </View>
                    <View>
                      <Text style={styles.cardAuthor}>{note.author.name}</Text>
                      <Text style={styles.cardTime}>
                        {new Date(note.createdAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </Text>
                    </View>
                  </View>

                  <View style={[styles.badge, { backgroundColor: moodMeta.bg }]}>
                    <Ionicons name={moodMeta.icon} size={12} color={moodMeta.color} />
                    <Text style={[styles.badgeText, { color: moodMeta.color }]}>
                      {moodMeta.label}
                    </Text>
                  </View>
                </View>

                <Text style={styles.cardBody}>{note.summary}</Text>
              </View>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: COLORS.canvas },
  container: { flex: 1, backgroundColor: COLORS.canvas },
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  composerCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 12,
  },
  composerTitle: { color: COLORS.textPrimary, fontSize: 16, fontWeight: "800" },
  pillRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  pillInactive: { backgroundColor: COLORS.surfaceMuted, borderColor: COLORS.borderStrong },
  pillText: { fontSize: 12, fontWeight: "700" },
  input: {
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: 12,
    padding: 12,
    minHeight: 78,
    textAlignVertical: "top",
    fontSize: 14,
    color: COLORS.textPrimary,
  },
  postBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingVertical: 13,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
  },
  postBtnText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  filterScroll: { gap: 8, paddingVertical: 2 },
  filterChip: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  filterChipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  filterText: { color: COLORS.textSecondary, fontSize: 12, fontWeight: "700" },
  filterTextActive: { color: "#FFFFFF" },
  emptyCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 20,
    alignItems: "center",
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  emptyText: { color: COLORS.textSecondary, fontSize: 13 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 15,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderLeftWidth: 4,
    gap: 10,
  },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  authorGroup: { flexDirection: "row", alignItems: "center", gap: 10 },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.primarySoft,
    justifyContent: "center",
    alignItems: "center",
  },
  avatarText: { color: "#FFFFFF", fontSize: 12, fontWeight: "800" },
  cardAuthor: { color: COLORS.textPrimary, fontSize: 14, fontWeight: "700" },
  cardTime: { color: COLORS.textMuted, fontSize: 11, fontWeight: "600" },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  badgeText: { fontSize: 11, fontWeight: "700" },
  cardBody: { color: COLORS.textPrimary, fontSize: 14, lineHeight: 21 },
});