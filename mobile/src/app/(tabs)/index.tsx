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
  TodayResponse,
  User,
} from "../../lib/api";
import {
  CATEGORY_META,
  COLORS,
  getGreeting,
  getInitials,
  MOOD_META,
} from "../../lib/theme";

export default function TodayTabScreen() {
  const [data, setData] = useState<TodayResponse | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<"ALL" | "UPCOMING" | "DONE">("ALL");

  const loadToday = useCallback(async () => {
    try {
      const { token, user } = await getSession();
      if (!token) {
        router.replace("/auth");
        return;
      }
      setCurrentUser(user);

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
        <ActivityIndicator size="large" color={COLORS.primary} />
      </SafeAreaView>
    );
  }

  if (!data) return null;

  const totalShifts = data.circle.shifts.length;
  const completedShifts = data.circle.shifts.filter((s) => s.status === "COMPLETED").length;
  const progressPct = totalShifts === 0 ? 0 : Math.round((completedShifts / totalShifts) * 100);

  const filteredShifts = data.circle.shifts.filter((s) => {
    if (filter === "UPCOMING") return s.status !== "COMPLETED";
    if (filter === "DONE") return s.status === "COMPLETED";
    return true;
  });

  const latestNote = data.circle.handoffNotes[0];
  const latestMood = latestNote ? MOOD_META[latestNote.mood || "GOOD"] || MOOD_META.GOOD : null;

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
        {/* Top Greeting & Care Recipient Hero */}
        <View style={styles.heroCard}>
          <View style={styles.heroTop}>
            <View>
              <Text style={styles.greetingText}>
                {getGreeting()}, {currentUser?.name?.split(" ")[0] || "Family"}
              </Text>
              <Text style={styles.heroTitle}>{data.circle.careRecipientName}</Text>
            </View>
            <View style={styles.circlePill}>
              <Ionicons name="shield-checkmark" size={13} color={COLORS.accentLight} />
              <Text style={styles.circlePillText}>{data.circle.name}</Text>
            </View>
          </View>

          {/* Daily Completion Progress Bar */}
          <View style={styles.progressSection}>
            <View style={styles.progressLabels}>
              <Text style={styles.progressLabel}>Daily Care Progress</Text>
              <Text style={styles.progressValue}>
                {completedShifts}/{totalShifts} ({progressPct}%)
              </Text>
            </View>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
            </View>
          </View>
        </View>

        {/* Latest Handoff Pulse Card */}
        {latestNote && latestMood && (
          <Pressable
            style={[styles.handoffBanner, { borderLeftColor: latestMood.color }]}
            onPress={() => router.push("/(tabs)/handoffs")}
          >
            <View style={styles.bannerHeader}>
              <View style={styles.bannerTitleGroup}>
                <Ionicons name={latestMood.icon} size={15} color={latestMood.color} />
                <Text style={[styles.bannerStatus, { color: latestMood.color }]}>
                  Latest Update • {latestMood.label}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} />
            </View>
            <Text style={styles.bannerSummary} numberOfLines={2}>
              <Text style={styles.bannerAuthor}>{latestNote.author.name}: </Text>
              {latestNote.summary}
            </Text>
          </Pressable>
        )}

        {/* Segmented Filter Control */}
        <View style={styles.segmentedBar}>
          {(["ALL", "UPCOMING", "DONE"] as const).map((tab) => {
            const active = filter === tab;
            const label =
              tab === "ALL"
                ? `All (${totalShifts})`
                : tab === "UPCOMING"
                ? `Pending (${totalShifts - completedShifts})`
                : `Done (${completedShifts})`;
            return (
              <Pressable
                key={tab}
                onPress={() => setFilter(tab)}
                style={[styles.segmentBtn, active && styles.segmentBtnActive]}
              >
                <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Responsibility Cards */}
        {filteredShifts.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconCircle}>
              <Ionicons name="calendar-clear-outline" size={28} color={COLORS.accent} />
            </View>
            <Text style={styles.emptyTitle}>All clear here</Text>
            <Text style={styles.emptySub}>
              Tap the + button in the corner to schedule medication, shifts, or appointments.
            </Text>
          </View>
        ) : (
          filteredShifts.map((shift) => {
            const done = shift.status === "COMPLETED";
            const catMeta = CATEGORY_META[shift.category] || CATEGORY_META.SHIFT;
            const timeStr = new Date(shift.scheduledAt).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            });

            return (
              <View key={shift.id} style={[styles.card, done && styles.cardCompleted]}>
                <View style={styles.cardTopRow}>
                  <View style={styles.metaGroup}>
                    <View style={[styles.catBadge, { backgroundColor: catMeta.bg }]}>
                      <Ionicons name={catMeta.icon} size={12} color={catMeta.color} />
                      <Text style={[styles.catText, { color: catMeta.color }]}>
                        {catMeta.label}
                      </Text>
                    </View>
                    <View style={styles.timeBadge}>
                      <Ionicons name="time-outline" size={12} color={COLORS.textSecondary} />
                      <Text style={styles.timeText}>{timeStr}</Text>
                    </View>
                  </View>

                  <Pressable onPress={() => handleDeleteShift(shift)} hitSlop={10}>
                    <Ionicons name="trash-outline" size={16} color={COLORS.textMuted} />
                  </Pressable>
                </View>

                <Pressable onPress={() => handleToggleShift(shift)} style={styles.taskRow}>
                  <View style={[styles.checkbox, done && styles.checkboxDone]}>
                    {done && <Ionicons name="checkmark" size={15} color="#FFFFFF" />}
                  </View>
                  <View style={styles.taskContent}>
                    <Text style={[styles.taskTitle, done && styles.taskTitleDone]}>
                      {shift.title}
                    </Text>
                    {!!shift.notes && (
                      <Text style={styles.taskNotes} numberOfLines={2}>
                        {shift.notes}
                      </Text>
                    )}
                    <View style={styles.assigneeFooter}>
                      <View style={styles.miniAvatar}>
                        <Text style={styles.miniAvatarText}>
                          {getInitials(shift.assignee?.name)}
                        </Text>
                      </View>
                      <Text style={styles.assigneeName}>
                        {shift.assignee?.name || "Unassigned"}
                      </Text>
                    </View>
                  </View>
                </Pressable>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Elevated Floating Action Button */}
      <Pressable style={styles.fab} onPress={() => router.push("/add-shift")}>
        <Ionicons name="add" size={26} color="#FFFFFF" />
        <Text style={styles.fabLabel}>Add Task</Text>
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: COLORS.canvas },
  container: { flex: 1, backgroundColor: COLORS.canvas },
  content: { padding: 16, gap: 14, paddingBottom: 100 },
  heroCard: {
    backgroundColor: COLORS.primary,
    borderRadius: 20,
    padding: 20,
    gap: 16,
    shadowColor: COLORS.primary,
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  heroTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 8 },
  greetingText: { color: "#94A3B8", fontSize: 13, fontWeight: "600" },
  heroTitle: { color: "#FFFFFF", fontSize: 23, fontWeight: "800", marginTop: 2 },
  circlePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(255,255,255,0.1)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  circlePillText: { color: COLORS.accentLight, fontSize: 11, fontWeight: "700" },
  progressSection: { gap: 6 },
  progressLabels: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  progressLabel: { color: "#CBD5E1", fontSize: 12, fontWeight: "600" },
  progressValue: { color: "#5EEAD4", fontSize: 12, fontWeight: "800" },
  progressTrack: {
    height: 8,
    backgroundColor: "rgba(255,255,255,0.14)",
    borderRadius: 999,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    backgroundColor: COLORS.accent,
    borderRadius: 999,
  },
  handoffBanner: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderLeftWidth: 4,
    gap: 4,
  },
  bannerHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  bannerTitleGroup: { flexDirection: "row", alignItems: "center", gap: 6 },
  bannerStatus: { fontSize: 12, fontWeight: "700" },
  bannerSummary: { color: COLORS.textSecondary, fontSize: 13, lineHeight: 19 },
  bannerAuthor: { color: COLORS.textPrimary, fontWeight: "700" },
  segmentedBar: {
    flexDirection: "row",
    backgroundColor: "#E2E8F0",
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 9,
    alignItems: "center",
  },
  segmentBtnActive: {
    backgroundColor: COLORS.surface,
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  segmentText: { color: COLORS.textSecondary, fontSize: 12, fontWeight: "700" },
  segmentTextActive: { color: COLORS.textPrimary },
  emptyCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 28,
    alignItems: "center",
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8,
  },
  emptyIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: COLORS.accentLight,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 4,
  },
  emptyTitle: { color: COLORS.textPrimary, fontSize: 16, fontWeight: "700" },
  emptySub: { color: COLORS.textSecondary, fontSize: 13, textAlign: "center", lineHeight: 19 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 15,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 10,
  },
  cardCompleted: { backgroundColor: COLORS.surfaceMuted, opacity: 0.85 },
  cardTopRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  metaGroup: { flexDirection: "row", alignItems: "center", gap: 8 },
  catBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  catText: { fontSize: 11, fontWeight: "700" },
  timeBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: COLORS.canvas,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  timeText: { color: COLORS.textPrimary, fontSize: 12, fontWeight: "700" },
  taskRow: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: COLORS.borderStrong,
    justifyContent: "center",
    alignItems: "center",
    marginTop: 1,
  },
  checkboxDone: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  taskContent: { flex: 1, gap: 4 },
  taskTitle: { color: COLORS.textPrimary, fontSize: 15, fontWeight: "700", lineHeight: 21 },
  taskTitleDone: { textDecorationLine: "line-through", color: COLORS.textMuted },
  taskNotes: { color: COLORS.textSecondary, fontSize: 13, lineHeight: 18 },
  assigneeFooter: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 },
  miniAvatar: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: COLORS.primarySoft,
    justifyContent: "center",
    alignItems: "center",
  },
  miniAvatarText: { color: "#FFFFFF", fontSize: 9, fontWeight: "800" },
  assigneeName: { color: COLORS.textSecondary, fontSize: 12, fontWeight: "600" },
  fab: {
    position: "absolute",
    right: 18,
    bottom: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: COLORS.primary,
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 14,
    elevation: 6,
    shadowColor: COLORS.primary,
    shadowOpacity: 0.28,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 },
  },
  fabLabel: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
});