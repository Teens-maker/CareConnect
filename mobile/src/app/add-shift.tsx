import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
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
  getActiveCircleId,
  getSession,
  ShiftCategory,
  TodayResponse,
} from "../lib/api";

const CATEGORIES: { key: ShiftCategory; label: string; color: string; bg: string }[] = [
  { key: "MEDICATION", label: "Medication", color: "#B91C1C", bg: "#FEE2E2" },
  { key: "SHIFT", label: "Care Shift", color: "#0369A1", bg: "#E0F2FE" },
  { key: "APPOINTMENT", label: "Appointment", color: "#6D28D9", bg: "#EDE9FE" },
  { key: "ERRAND", label: "Errand", color: "#B45309", bg: "#FEF3C7" },
];

function buildScheduledIso(timeText: string): string {
  const now = new Date();
  const match = timeText.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return now.toISOString();
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return now.toISOString();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes, 0).toISOString();
}

export default function AddShiftModal() {
  const [circleData, setCircleData] = useState<TodayResponse | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<ShiftCategory>("MEDICATION");
  const [timeText, setTimeText] = useState("20:00");
  const [assigneeId, setAssigneeId] = useState<string | undefined>(undefined);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadMembers = useCallback(async () => {
    const { user } = await getSession();
    const circleId = await getActiveCircleId();
    if (!circleId) return;
    const today = await api.getToday(circleId);
    setCircleData(today);
    setAssigneeId(user?.id || today.circle.members[0]?.user.id);
  }, []);

  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  async function handleSave() {
    if (!circleData || !title.trim()) {
      Alert.alert("Missing Title", "Please describe the care task or medication.");
      return;
    }
    setSubmitting(true);
    try {
      await api.createShift(circleData.circle.id, {
        title: title.trim(),
        category,
        scheduledAt: buildScheduledIso(timeText),
        assigneeId,
        notes: notes.trim() || undefined,
      });
      router.back();
    } catch (err: any) {
      Alert.alert("Error", err.message || "Could not schedule responsibility");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.label}>Category</Text>
        <View style={styles.pillRow}>
          {CATEGORIES.map((cat) => {
            const active = category === cat.key;
            return (
              <Pressable
                key={cat.key}
                onPress={() => setCategory(cat.key)}
                style={[
                  styles.pill,
                  active ? { backgroundColor: cat.bg, borderColor: cat.color } : styles.pillInactive,
                ]}
              >
                <Text style={[styles.pillText, { color: active ? cat.color : "#475569" }]}>
                  {cat.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.label}>Responsibility Title</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g., Evening blood pressure medication"
          value={title}
          onChangeText={setTitle}
        />

        <Text style={styles.label}>Scheduled Time (24h HH:MM)</Text>
        <TextInput
          style={[styles.input, { width: 120, fontWeight: "700" }]}
          placeholder="20:00"
          value={timeText}
          onChangeText={setTimeText}
          maxLength={5}
        />

        <Text style={styles.label}>Assign to Family Member</Text>
        <View style={styles.pillRow}>
          {circleData?.circle.members.map((m) => {
            const selected = assigneeId === m.user.id;
            return (
              <Pressable
                key={m.user.id}
                onPress={() => setAssigneeId(m.user.id)}
                style={[styles.memberChip, selected && styles.memberChipActive]}
              >
                <Text style={[styles.memberText, selected && styles.memberTextActive]}>
                  @{m.user.name}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.label}>Optional Instructions</Text>
        <TextInput
          style={[styles.input, { minHeight: 72, textAlignVertical: "top" }]}
          placeholder="Dosage notes, clinic address, or meal instructions..."
          value={notes}
          onChangeText={setNotes}
          multiline
        />

        <Pressable style={styles.saveBtn} onPress={handleSave} disabled={submitting}>
          {submitting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.saveBtnText}>Save Responsibility</Text>
          )}
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F8FAFC" },
  content: { padding: 20, gap: 12 },
  label: { color: "#334155", fontSize: 13, fontWeight: "700", marginTop: 4 },
  pillRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  pillInactive: { backgroundColor: "#FFFFFF", borderColor: "#CBD5E1" },
  pillText: { fontSize: 13, fontWeight: "700" },
  input: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: "#0F172A",
  },
  memberChip: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  memberChipActive: { backgroundColor: "#0F172A", borderColor: "#0F172A" },
  memberText: { color: "#334155", fontSize: 13, fontWeight: "700" },
  memberTextActive: { color: "#FFFFFF" },
  saveBtn: {
    backgroundColor: "#0F172A",
    borderRadius: 12,
    paddingVertical: 15,
    alignItems: "center",
    marginTop: 12,
  },
  saveBtnText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
});