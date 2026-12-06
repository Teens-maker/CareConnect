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
import { Ionicons } from "@expo/vector-icons";
import {
  api,
  getActiveCircleId,
  getSession,
  ShiftCategory,
  TodayResponse,
} from "../lib/api";
import { CATEGORY_META, COLORS, getInitials } from "../lib/theme";

const CATEGORY_KEYS: ShiftCategory[] = ["MEDICATION", "SHIFT", "APPOINTMENT", "ERRAND"];
const TIME_PRESETS = ["08:00", "12:00", "18:00", "20:00"];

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
        <View style={styles.catGrid}>
          {CATEGORY_KEYS.map((key) => {
            const cat = CATEGORY_META[key];
            const active = category === key;
            return (
              <Pressable
                key={key}
                onPress={() => setCategory(key)}
                style={[
                  styles.catCard,
                  active ? { backgroundColor: cat.bg, borderColor: cat.color } : styles.catCardInactive,
                ]}
              >
                <Ionicons
                  name={cat.icon}
                  size={18}
                  color={active ? cat.color : COLORS.textSecondary}
                />
                <Text style={[styles.catLabel, { color: active ? cat.color : COLORS.textPrimary }]}>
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
          placeholderTextColor={COLORS.textMuted}
          value={title}
          onChangeText={setTitle}
        />

        <Text style={styles.label}>Scheduled Time</Text>
        <View style={styles.timeRow}>
          <TextInput
            style={[styles.input, styles.timeInput]}
            placeholder="20:00"
            value={timeText}
            onChangeText={setTimeText}
            maxLength={5}
          />
          <View style={styles.presetRow}>
            {TIME_PRESETS.map((preset) => {
              const active = timeText === preset;
              return (
                <Pressable
                  key={preset}
                  onPress={() => setTimeText(preset)}
                  style={[styles.presetChip, active && styles.presetChipActive]}
                >
                  <Text style={[styles.presetText, active && styles.presetTextActive]}>
                    {preset}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <Text style={styles.label}>Assign to Family Member</Text>
        <View style={styles.memberRow}>
          {circleData?.circle.members.map((m) => {
            const selected = assigneeId === m.user.id;
            return (
              <Pressable
                key={m.user.id}
                onPress={() => setAssigneeId(m.user.id)}
                style={[styles.memberChip, selected && styles.memberChipActive]}
              >
                <View style={[styles.avatar, selected && styles.avatarActive]}>
                  <Text style={[styles.avatarText, selected && styles.avatarTextActive]}>
                    {getInitials(m.user.name)}
                  </Text>
                </View>
                <Text style={[styles.memberText, selected && styles.memberTextActive]}>
                  {m.user.name}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.label}>Care Instructions (Optional)</Text>
        <TextInput
          style={[styles.input, { minHeight: 76, textAlignVertical: "top" }]}
          placeholder="Dosage instructions, clinic details, or meal notes..."
          placeholderTextColor={COLORS.textMuted}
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
  container: { flex: 1, backgroundColor: COLORS.canvas },
  content: { padding: 20, gap: 12, paddingBottom: 36 },
  label: { color: COLORS.textPrimary, fontSize: 13, fontWeight: "800", marginTop: 4 },
  catGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  catCard: {
    width: "48%",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  catCardInactive: { backgroundColor: COLORS.surface, borderColor: COLORS.border },
  catLabel: { fontSize: 13, fontWeight: "700" },
  input: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: COLORS.textPrimary,
  },
  timeRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  timeInput: { width: 84, textAlign: "center", fontWeight: "800" },
  presetRow: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  presetChip: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  presetChipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  presetText: { color: COLORS.textSecondary, fontSize: 12, fontWeight: "700" },
  presetTextActive: { color: "#FFFFFF" },
  memberRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  memberChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  memberChipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  avatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: COLORS.canvas,
    justifyContent: "center",
    alignItems: "center",
  },
  avatarActive: { backgroundColor: COLORS.accent },
  avatarText: { color: COLORS.textPrimary, fontSize: 10, fontWeight: "800" },
  avatarTextActive: { color: "#FFFFFF" },
  memberText: { color: COLORS.textPrimary, fontSize: 13, fontWeight: "700" },
  memberTextActive: { color: "#FFFFFF" },
  saveBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: "center",
    marginTop: 12,
  },
  saveBtnText: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
});