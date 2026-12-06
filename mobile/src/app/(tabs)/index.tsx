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
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import {
  api,
  CareShift,
  clearSession,
  getActiveCircleId,
  getSession,
  setActiveCircleId,
  ShiftCategory,
  TodayResponse,
} from "../../lib/api";

const CATEGORIES: Record<ShiftCategory, { label: string; color: string; bg: string }> = {
  MEDICATION: { label: "Medication", color: "#B91C1C", bg: "#FEE2E2" },
  SHIFT: { label: "Care Shift", color: "#0369A1", bg: "#E0F2FE" },
  APPOINTMENT: { label: "Appt", color: "#6D28D9", bg: "#EDE9FE" },
  ERRAND: { label: "Errand", color: "#B45309", bg: "#FEF3C7" },
};

export default function TodayTabScreen() {
  const [data, setData] = useState<TodayResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<"ALL" | "UPCOMING" | "DONE">("ALL");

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

  useFocusEffect(
    useCallback(() => {
      loadToday();
    }, [loadToday])
  );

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

  if (loading) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator size="large" color="#0F172A" />
      </SafeAreaView>
    );
  }

  if (!data) return null;

  const totalShifts = data.circle.shifts.length;
  const completedShifts = data.circle.shifts.filter((s) => s.status === "COMPLETED").length;

  const filteredShifts = data.circle.shifts.filter((s) => {
    if (filter === "UPCOMING") return s.status !== "COMPLETED";
    if (filter === "DONE") return s.status === "COMPLETED";
    return true;
  });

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
        {/* Summary Hero Card */}
        <View style={styles.heroCard}>
          <Text style={styles.heroBadge}>{data.circle.name.toUpperCase()}</Text>
          <Text style={styles.heroTitle}>Care for {data.circle.careRecipientName}</Text>
          <Text style={styles.heroProgress}>
            {completedShifts} of {totalShifts} responsibilities completed today
          </Text>
        </View>

        {/* Latest Handoff Banner (Tap to jump to Handoffs tab) */}
        {data.circle.handoffNotes.length > 0 && (
          <Pressable
            style={styles.latestNoteBanner}
            onPress={() => router.push("/(tabs)/handoffs")}
          >
            <View style={styles.bannerTop}>
              <Text style={styles.bannerLabel}>LATEST HANDOFF NOTE</Text>
              <Text style={styles.bannerLink}>View All →</Text>
            </View>
            <Text style={styles.bannerText} numberOfLines={2}>
              {data.circle.handoffNotes[0].author.name}: {data.circle.handoffNotes[0].summary}
            </Text>
          </Pressable>
        )}

        {/* Filter Pills */}
        <View style={styles.filterRow}>
          {(["ALL", "UPCOMING", "DONE"] as const).map((tab) => {
            const active = filter === tab;
            return (
              <Pressable
                key={tab}
                onPress={() => setFilter(tab)}
                style={[styles.filterPill, active && styles.filterPillActive]}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>
                  {tab === "ALL" ? `All (${totalShifts})` : tab === "UPCOMING" ? "Upcoming" : "Completed"}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Responsibility List */}
        {filteredShifts.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>Nothing here yet</Text>
            <Text style={styles.emptySub}>
              Tap the + button below to schedule a medication check, care shift, or appointment.
            </Text>
          </View>
        ) : (
          filteredShifts.map((shift) => {
            const done = shift.status === "COMPLETED";
            const catMeta = CATEGORIES[shift.category] || CATEGORIES.SHIFT;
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
                    <Ionicons name="close" size={18} color="#94A3B8" />
                  </Pressable>
                </View>

                <Pressable onPress={() => handleToggleShift(shift)} style={styles.shiftBody}>
                  <Text style={[styles.cardTitle, done && styles.textStrike]}>
                    {done ? "✓ " : "○ "}
                    {shift.title}
                  </Text>
                  <Text style={styles.cardMeta}>
                    Assigned to {shift.assignee?.name || "Unassigned"} • {shift.status}
                  </Text>
                </Pressable>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Floating Action Button -> Opens Modal Sheet */}
      <Pressable style={styles.fab} onPress={() => router.push("/add-shift")}>
        <Ionicons name="add" size={28} color="#FFFFFF" />
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "#F1F5F9" },
  container: { flex: 1, backgroundColor: "#F1F5F9" },
  content: { padding: 16, gap: 14, paddingBottom: 96 },
  heroCard: { backgroundColor: "#0F172A", borderRadius: 16, padding: 18, gap: 4 },
  heroBadge: { color: "#38BDF8", fontSize: 11, fontWeight: "700", letterSpacing: 1 },
  heroTitle: { color: "#FFFFFF", fontSize: 22, fontWeight: "700" },
  heroProgress: { color: "#CBD5E1", fontSize: 13, marginTop: 2 },
  latestNoteBanner: {
    backgroundColor: "#E0F2FE",
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: "#BAE6FD",
    gap: 4,
  },
  bannerTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  bannerLabel: { color: "#0369A1", fontSize: 11, fontWeight: "800", letterSpacing: 0.5 },
  bannerLink: { color: "#0284C7", fontSize: 12, fontWeight: "700" },
  bannerText: { color: "#0F172A", fontSize: 13, fontWeight: "500" },
  filterRow: { flexDirection: "row", gap: 8 },
  filterPill: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  filterPillActive: { backgroundColor: "#0F172A", borderColor: "#0F172A" },
  filterText: { color: "#475569", fontSize: 13, fontWeight: "700" },
  filterTextActive: { color: "#FFFFFF" },
  emptyCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    padding: 24,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    gap: 6,
  },
  emptyTitle: { color: "#0F172A", fontSize: 16, fontWeight: "700" },
  emptySub: { color: "#64748B", fontSize: 13, textAlign: "center", lineHeight: 19 },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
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
  shiftBody: { gap: 3 },
  cardTitle: { color: "#0F172A", fontSize: 15, fontWeight: "600" },
  textStrike: { textDecorationLine: "line-through", color: "#64748B" },
  cardMeta: { color: "#64748B", fontSize: 12, fontWeight: "500" },
  fab: {
    position: "absolute",
    right: 20,
    bottom: 20,
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: "#0F172A",
    justifyContent: "center",
    alignItems: "center",
    elevation: 5,
    shadowColor: "#0F172A",
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
});