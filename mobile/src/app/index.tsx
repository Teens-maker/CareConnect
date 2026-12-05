import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import {
  api,
  CareShift,
  clearSession,
  getActiveCircleId,
  getSession,
  HandoffMood,
  setActiveCircleId,
  ShiftCategory,
  TodayResponse,
} from "../lib/api";

const CATEGORIES: { key: ShiftCategory; label: string; color: string; bg: string }[] = [
  { key: "MEDICATION", label: "Medication", color: "#B91C1C", bg: "#FEE2E2" },
  { key: "SHIFT", label: "Care Shift", color: "#0369A1", bg: "#E0F2FE" },
  { key: "APPOINTMENT", label: "Appt", color: "#6D28D9", bg: "#EDE9FE" },
  { key: "ERRAND", label: "Errand", color: "#B45309", bg: "#FEF3C7" },
];

const MOODS: { key: HandoffMood; label: string; color: string; bg: string }[] = [
  { key: "GOOD", label: "Doing Well", color: "#15803D", bg: "#DCFCE7" },
  { key: "FAIR", label: "Fair / Tired", color: "#B45309", bg: "#FEF3C7" },
  { key: "NEEDS_ATTENTION", label: "Needs Attention", color: "#B91C1C", bg: "#FEE2E2" },
];

function buildScheduledIso(timeText: string): string {
  const now = new Date();
  const match = timeText.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return now.toISOString();
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return now.toISOString();
  const scheduled = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes, 0);
  return scheduled.toISOString();
}

export default function TodayScreen() {
  const [data, setData] = useState<TodayResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Handoff state
  const [newHandoffText, setNewHandoffText] = useState("");
  const [selectedMood, setSelectedMood] = useState<HandoffMood>("GOOD");

  // Shift composer state
  const [newShiftTitle, setNewShiftTitle] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<ShiftCategory>("MEDICATION");
  const [shiftTime, setShiftTime] = useState("20:00");
  const [selectedAssigneeId, setSelectedAssigneeId] = useState<string | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);

  const loadToday = useCallback(async () => {
    try {
      const { token, user } = await getSession();
      if (!token) {
        router.replace("/auth");
        return;
      }

      let circleId = await getActiveCircleId();
      if (!circleId) {
        const circles = await api.listCircles();
        if (circles.length === 0) {
          router.replace("/circle-setup");
          return;
        }
        circleId = circles[0].id;
        await setActiveCircleId(circleId);
      }

      const todayData = await api.getToday(circleId);
      setData(todayData);
      setSelectedAssigneeId((prev) => prev || user?.id || todayData.circle.members[0]?.user.id);
    } catch (err: any) {
      if (String(err.message).toLowerCase().includes("token")) {
        await clearSession();
        router.replace("/auth");
      } else {
        Alert.alert("Sync Error", err.message || "Could not load Care Circle");
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadToday();
  }, [loadToday]);

  async function handleShareInvite() {
    if (!data) return;
    try {
      await Share.share({
        message: `Join our "${data.circle.name}" CareConnect circle to coordinate care for ${data.circle.careRecipientName}.\n\nUse Family Invite Code: ${data.circle.inviteCode}`,
      });
    } catch {
      // User dismissed share sheet
    }
  }

  async function handleToggleShift(shift: CareShift) {
    if (!data) return;
    const nextStatus = shift.status === "COMPLETED" ? "SCHEDULED" : "COMPLETED";
    try {
      await api.updateShiftStatus(data.circle.id, shift.id, nextStatus);
      await loadToday();
    } catch (err: any) {
      Alert.alert("Error", err.message || "Could not update shift");
    }
  }

  async function handleDeleteShift(shift: CareShift) {
    if (!data) return;
    Alert.alert("Remove Responsibility", `Delete "${shift.title}"?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            await api.deleteShift(data.circle.id, shift.id);
            await loadToday();
          } catch (err: any) {
            Alert.alert("Error", err.message || "Could not delete shift");
          }
        },
      },
    ]);
  }

  async function handleAddShift() {
    if (!data || !newShiftTitle.trim()) {
      Alert.alert("Missing Title", "Enter a shift, medication, or task description.");
      return;
    }
    setSubmitting(true);
    try {
      await api.createShift(data.circle.id, {
        title: newShiftTitle.trim(),
        category: selectedCategory,
        scheduledAt: buildScheduledIso(shiftTime),
        assigneeId: selectedAssigneeId,
      });
      setNewShiftTitle("");
      await loadToday();
    } catch (err: any) {
      Alert.alert("Error", err.message || "Could not add shift");
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePostHandoff() {
    if (!data || !newHandoffText.trim()) return;
    setSubmitting(true);
    try {
      await api.createHandoff(data.circle.id, newHandoffText.trim(), selectedMood);
      setNewHandoffText("");
      await loadToday();
    } catch (err: any) {
      Alert.alert("Error", err.message || "Could not post handoff note");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLogout() {
    await clearSession();
    router.replace("/auth");
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator size="large" color="#0F172A" />
      </SafeAreaView>
    );
  }

  if (!data) return null;

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadToday();
            }}
          />
        }
      >
        {/* Care Circle Header & Family Roster */}
        <View style={styles.headerCard}>
          <View style={styles.headerTopRow}>
            <Text style={styles.circleBadge}>{data.circle.name.toUpperCase()}</Text>
            <Pressable onPress={handleLogout}>
              <Text style={styles.logoutText}>Sign Out</Text>
            </Pressable>
          </View>
          <Text style={styles.title}>Care for {data.circle.careRecipientName}</Text>

          <View style={styles.inviteRow}>
            <Text style={styles.subtitle}>
              Invite Code: <Text style={styles.codeHighlight}>{data.circle.inviteCode}</Text>
            </Text>
            <Pressable style={styles.shareBtn} onPress={handleShareInvite}>
              <Text style={styles.shareBtnText}>Share Code</Text>
            </Pressable>
          </View>

          <View style={styles.rosterRow}>
            <Text style={styles.rosterLabel}>Family Circle ({data.circle.members.length}): </Text>
            {data.circle.members.map((m) => (
              <View key={m.id} style={styles.memberChip}>
                <Text style={styles.memberChipText}>{m.user.name}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Shift Handoff Notes */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Shift Handoff Notes</Text>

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

          <View style={styles.inlineRow}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder="Write a care update for family..."
              value={newHandoffText}
              onChangeText={setNewHandoffText}
            />
            <Pressable style={styles.actionBtn} onPress={handlePostHandoff} disabled={submitting}>
              <Text style={styles.actionBtnText}>Post</Text>
            </Pressable>
          </View>

          {data.circle.handoffNotes.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.cardMeta}>No handoff notes yet. Post the first update above.</Text>
            </View>
          ) : (
            data.circle.handoffNotes.map((note) => {
              const moodMeta = MOODS.find((m) => m.key === note.mood) || MOODS[0];
              return (
                <View key={note.id} style={styles.card}>
                  <View style={styles.cardHeaderRow}>
                    <Text style={styles.cardMeta}>
                      {note.author.name} •{" "}
                      {new Date(note.createdAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </Text>
                    <View style={[styles.badge, { backgroundColor: moodMeta.bg }]}>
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
        </View>

        {/* Shared Responsibilities / Shifts */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Today&apos;s Responsibilities</Text>

          <View style={styles.composerCard}>
            {/* Category Picker */}
            <View style={styles.pillRow}>
              {CATEGORIES.map((cat) => {
                const active = selectedCategory === cat.key;
                return (
                  <Pressable
                    key={cat.key}
                    onPress={() => setSelectedCategory(cat.key)}
                    style={[
                      styles.pill,
                      active
                        ? { backgroundColor: cat.bg, borderColor: cat.color }
                        : styles.pillInactive,
                    ]}
                  >
                    <Text style={[styles.pillText, { color: active ? cat.color : "#475569" }]}>
                      {cat.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Title + Time */}
            <View style={styles.inlineRow}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="Task (e.g., Evening blood pressure meds)"
                value={newShiftTitle}
                onChangeText={setNewShiftTitle}
              />
              <TextInput
                style={[styles.input, styles.timeInput]}
                placeholder="20:00"
                value={shiftTime}
                onChangeText={setShiftTime}
                maxLength={5}
              />
            </View>

            {/* Assignee Picker + Add Button */}
            <View style={styles.assigneeRow}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.assigneeList}>
                {data.circle.members.map((m) => {
                  const isSelected = selectedAssigneeId === m.user.id;
                  return (
                    <Pressable
                      key={m.user.id}
                      onPress={() => setSelectedAssigneeId(m.user.id)}
                      style={[styles.assigneeChip, isSelected && styles.assigneeChipActive]}
                    >
                      <Text
                        style={[
                          styles.assigneeChipText,
                          isSelected && styles.assigneeChipTextActive,
                        ]}
                      >
                        @{m.user.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <Pressable style={styles.actionBtn} onPress={handleAddShift} disabled={submitting}>
                <Text style={styles.actionBtnText}>Add</Text>
              </Pressable>
            </View>
          </View>

          {data.circle.shifts.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.cardMeta}>No tasks scheduled yet. Add one above.</Text>
            </View>
          ) : (
            data.circle.shifts.map((shift) => {
              const done = shift.status === "COMPLETED";
              const catMeta = CATEGORIES.find((c) => c.key === shift.category) || CATEGORIES[1];
              const timeStr = new Date(shift.scheduledAt).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              });

              return (
                <View key={shift.id} style={[styles.card, done && styles.cardCompleted]}>
                  <View style={styles.cardHeaderRow}>
                    <View style={styles.badgeGroup}>
                      <View style={[styles.badge, { backgroundColor: catMeta.bg }]}>
                        <Text style={[styles.badgeText, { color: catMeta.color }]}>
                          {catMeta.label}
                        </Text>
                      </View>
                      <Text style={styles.timeTag}>{timeStr}</Text>
                    </View>
                    <Pressable onPress={() => handleDeleteShift(shift)} hitSlop={8}>
                      <Text style={styles.deleteText}>✕</Text>
                    </Pressable>
                  </View>

                  <Pressable onPress={() => handleToggleShift(shift)} style={styles.shiftBody}>
                    <Text style={[styles.cardTitle, done && styles.textStrike]}>
                      {done ? "✓ " : "○ "}
                      {shift.title}
                    </Text>
                    <Text style={styles.cardMeta}>
                      Assigned to: {shift.assignee?.name || "Unassigned"} • {shift.status}
                    </Text>
                  </Pressable>
                </View>
              );
            })
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "#F1F5F9" },
  container: { flex: 1, backgroundColor: "#F1F5F9" },
  content: { padding: 16, gap: 18, paddingBottom: 32 },
  headerCard: { backgroundColor: "#0F172A", borderRadius: 16, padding: 18, gap: 10 },
  headerTopRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  circleBadge: { color: "#38BDF8", fontSize: 11, fontWeight: "700", letterSpacing: 1 },
  logoutText: { color: "#94A3B8", fontSize: 12, fontWeight: "600" },
  title: { color: "#FFFFFF", fontSize: 22, fontWeight: "700" },
  inviteRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  subtitle: { color: "#CBD5E1", fontSize: 13 },
  codeHighlight: { color: "#38BDF8", fontWeight: "800", letterSpacing: 1 },
  shareBtn: {
    backgroundColor: "#1E293B",
    borderWidth: 1,
    borderColor: "#38BDF8",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  shareBtnText: { color: "#38BDF8", fontSize: 12, fontWeight: "700" },
  rosterRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 2 },
  rosterLabel: { color: "#94A3B8", fontSize: 12 },
  memberChip: {
    backgroundColor: "#1E293B",
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  memberChipText: { color: "#E2E8F0", fontSize: 12, fontWeight: "600" },
  section: { gap: 8 },
  sectionTitle: { color: "#334155", fontSize: 15, fontWeight: "700" },
  pillRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  pill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  pillInactive: { backgroundColor: "#FFFFFF", borderColor: "#CBD5E1" },
  pillText: { fontSize: 12, fontWeight: "700" },
  composerCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    gap: 10,
  },
  inlineRow: { flexDirection: "row", gap: 8 },
  input: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: "#0F172A",
  },
  timeInput: { width: 72, textAlign: "center", fontWeight: "700" },
  assigneeRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  assigneeList: { gap: 6, alignItems: "center" },
  assigneeChip: {
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  assigneeChipActive: { backgroundColor: "#0F172A", borderColor: "#0F172A" },
  assigneeChipText: { color: "#334155", fontSize: 12, fontWeight: "600" },
  assigneeChipTextActive: { color: "#FFFFFF" },
  actionBtn: {
    backgroundColor: "#0F172A",
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    justifyContent: "center",
  },
  actionBtnText: { color: "#FFFFFF", fontWeight: "700", fontSize: 14 },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    gap: 6,
  },
  cardCompleted: { backgroundColor: "#F8FAFC", borderColor: "#CBD5E1" },
  cardHeaderRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  badgeGroup: { flexDirection: "row", alignItems: "center", gap: 8 },
  badge: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  badgeText: { fontSize: 11, fontWeight: "700" },
  timeTag: { color: "#0F172A", fontSize: 12, fontWeight: "700" },
  deleteText: { color: "#94A3B8", fontSize: 14, fontWeight: "700", paddingHorizontal: 4 },
  shiftBody: { gap: 3 },
  cardTitle: { color: "#0F172A", fontSize: 15, fontWeight: "600" },
  textStrike: { textDecorationLine: "line-through", color: "#64748B" },
  cardMeta: { color: "#64748B", fontSize: 12, fontWeight: "500" },
  cardBody: { color: "#1E293B", fontSize: 14, lineHeight: 20 },
});