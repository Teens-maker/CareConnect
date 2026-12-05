import { useCallback, useEffect, useState } from "react";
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
import { router } from "expo-router";
import {
  api,
  CareShift,
  clearSession,
  getActiveCircleId,
  getSession,
  setActiveCircleId,
  TodayResponse,
} from "../lib/api";

export default function TodayScreen() {
  const [data, setData] = useState<TodayResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [newShiftTitle, setNewShiftTitle] = useState("");
  const [newHandoffText, setNewHandoffText] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadToday = useCallback(async () => {
    try {
      const { token } = await getSession();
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

  async function handleAddShift() {
    if (!data || !newShiftTitle.trim()) return;
    setSubmitting(true);
    try {
      await api.createShift(data.circle.id, {
        title: newShiftTitle.trim(),
        scheduledAt: new Date().toISOString(),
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
      await api.createHandoff(data.circle.id, newHandoffText.trim(), "GOOD");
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
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadToday(); }} />}
      >
        <View style={styles.headerCard}>
          <View style={styles.headerTopRow}>
            <Text style={styles.circleBadge}>{data.circle.name.toUpperCase()}</Text>
            <Pressable onPress={handleLogout}>
              <Text style={styles.logoutText}>Sign Out</Text>
            </Pressable>
          </View>
          <Text style={styles.title}>Care for {data.circle.careRecipientName}</Text>
          <Text style={styles.subtitle}>
            Family Invite Code: <Text style={styles.codeHighlight}>{data.circle.inviteCode}</Text> • Role: {data.currentUserRole}
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Shift Handoff Notes</Text>
          <View style={styles.inlineRow}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder="Write a quick care update for family..."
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
            data.circle.handoffNotes.map((note) => (
              <View key={note.id} style={styles.card}>
                <Text style={styles.cardMeta}>
                  {note.author.name} • {new Date(note.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </Text>
                <Text style={styles.cardBody}>{note.summary}</Text>
              </View>
            ))
          )}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Today&apos;s Responsibilities (Tap to Complete)</Text>
          <View style={styles.inlineRow}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder="Add shift or medication check..."
              value={newShiftTitle}
              onChangeText={setNewShiftTitle}
            />
            <Pressable style={styles.actionBtn} onPress={handleAddShift} disabled={submitting}>
              <Text style={styles.actionBtnText}>Add</Text>
            </Pressable>
          </View>

          {data.circle.shifts.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.cardMeta}>No tasks scheduled yet. Add one above.</Text>
            </View>
          ) : (
            data.circle.shifts.map((shift) => {
              const done = shift.status === "COMPLETED";
              return (
                <Pressable
                  key={shift.id}
                  onPress={() => handleToggleShift(shift)}
                  style={[styles.card, done && styles.cardCompleted]}
                >
                  <Text style={[styles.cardTitle, done && styles.textStrike]}>
                    {done ? "✓ " : "○ "}
                    {shift.title}
                  </Text>
                  <Text style={styles.cardMeta}>
                    Assigned to: {shift.assignee?.name || "Unassigned"} • Status: {shift.status}
                  </Text>
                </Pressable>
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
  content: { padding: 16, gap: 18 },
  headerCard: { backgroundColor: "#0F172A", borderRadius: 16, padding: 20, gap: 6 },
  headerTopRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  circleBadge: { color: "#38BDF8", fontSize: 11, fontWeight: "700", letterSpacing: 1 },
  logoutText: { color: "#94A3B8", fontSize: 12, fontWeight: "600" },
  title: { color: "#FFFFFF", fontSize: 22, fontWeight: "700" },
  subtitle: { color: "#CBD5E1", fontSize: 13 },
  codeHighlight: { color: "#38BDF8", fontWeight: "700" },
  section: { gap: 8 },
  sectionTitle: { color: "#334155", fontSize: 15, fontWeight: "700" },
  inlineRow: { flexDirection: "row", gap: 8 },
  input: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: "#0F172A",
  },
  actionBtn: {
    backgroundColor: "#0F172A",
    borderRadius: 10,
    paddingHorizontal: 16,
    justifyContent: "center",
  },
  actionBtnText: { color: "#FFFFFF", fontWeight: "700", fontSize: 14 },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    gap: 4,
  },
  cardCompleted: { backgroundColor: "#F8FAFC", borderColor: "#CBD5E1" },
  cardTitle: { color: "#0F172A", fontSize: 15, fontWeight: "600" },
  textStrike: { textDecorationLine: "line-through", color: "#64748B" },
  cardMeta: { color: "#64748B", fontSize: 12, fontWeight: "500" },
  cardBody: { color: "#1E293B", fontSize: 14, lineHeight: 20 },
});
