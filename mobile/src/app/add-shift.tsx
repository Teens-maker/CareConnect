import { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { api, ApiError, getActiveCircleId, getSession, ShiftCategory, TodayResponse } from "../lib/api";
import { notify } from "../lib/actions";
import { CATEGORY_META, COLORS, FONTS, isSameDay, RADIUS, SPACE, TOUCH, TYPE } from "../lib/theme";
import { Banner, Button, Chip } from "../components/ui";

const CATEGORIES: ShiftCategory[] = ["MEDICATION", "SHIFT", "APPOINTMENT", "ERRAND"];
const TIME_PRESETS = ["08:00", "12:00", "14:00", "18:00", "20:00"];

function parseDateParam(value?: string | string[]): Date | null {
  const v = Array.isArray(value) ? value[0] : value;
  const m = v?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

function parseTime(text: string): { h: number; m: number } | null {
  const match = text.trim().match(/^(\d{1,2})[:h.]?(\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  return h <= 23 && m <= 59 ? { h, m } : null;
}

function dayLabel(d: Date, today: Date) {
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  return d.toLocaleDateString([], { weekday: "short", day: "numeric" });
}

export default function AddTaskScreen() {
  const params = useLocalSearchParams<{ date?: string }>();
  const today = useMemo(() => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate());
  }, []);
  const days = useMemo(
    () =>
      Array.from({ length: 14 }, (_, i) => {
        const d = new Date(today);
        d.setDate(today.getDate() + i);
        return d;
      }),
    [today]
  );

  const [circle, setCircle] = useState<TodayResponse | null>(null);
  const [meId, setMeId] = useState<string | undefined>();
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<ShiftCategory>("MEDICATION");
  const [day, setDay] = useState<Date>(() => {
    const fromPlan = parseDateParam(params.date);
    return fromPlan && fromPlan >= today ? fromPlan : today;
  });
  const [timeText, setTimeText] = useState("08:00");
  // undefined while loading, null = nobody yet
  const [assigneeId, setAssigneeId] = useState<string | null | undefined>();
  const [location, setLocation] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { user } = await getSession();
      const circleId = await getActiveCircleId();
      if (!circleId) return;
      try {
        const data = await api.getToday(circleId);
        setCircle(data);
        setMeId(user?.id);
        setAssigneeId(user?.id);
      } catch (err) {
        setProblem(err instanceof ApiError ? err.message : "Couldn't load your circle.");
      }
    })();
  }, []);

  // Chip list starts at today; show a picked Plan date even if it's further out.
  const dayOptions = days.some((d) => isSameDay(d, day)) ? days : [...days, day];
  const time = parseTime(timeText);
  const isPreset = TIME_PRESETS.includes(timeText);
  const scheduled = time ? new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.h, time.m) : null;
  const inPast = !!scheduled && scheduled.getTime() < Date.now() - 60_000;
  const helpers = circle?.circle.members.filter((m) => m.role !== "VIEWER") ?? [];

  async function save() {
    if (!circle) return;
    if (!title.trim()) return setProblem("Add a short title, like “Evening medicine”.");
    if (!scheduled) return setProblem("Enter a time like 08:00 or 14:30.");
    setProblem(null);
    setSaving(true);
    try {
      await api.createShift(circle.circle.id, {
        title: title.trim(),
        category,
        scheduledAt: scheduled.toISOString(),
        assigneeId: assigneeId ?? null,
        notes: notes.trim() || undefined,
        location: location.trim() || undefined,
      });
      router.back();
    } catch (err) {
      notify("Couldn't save the task", err instanceof ApiError ? err.message : "Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ScrollView style={{ backgroundColor: COLORS.canvas }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.label}>What needs doing?</Text>
      <TextInput
        accessibilityLabel="Task title"
        style={styles.input}
        placeholder="e.g. Evening medicine"
        placeholderTextColor={COLORS.textMuted}
        value={title}
        onChangeText={setTitle}
        maxLength={120}
      />

      <Text style={styles.label}>Type</Text>
      <View style={styles.wrap} accessibilityRole="radiogroup">
        {CATEGORIES.map((c) => (
          <Chip
            key={c}
            label={CATEGORY_META[c].label}
            icon={CATEGORY_META[c].icon}
            selected={category === c}
            onPress={() => setCategory(c)}
          />
        ))}
      </View>

      <Text style={styles.label}>Day</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: SPACE.sm }}>
        {dayOptions.map((d) => (
          <Chip key={d.toISOString()} label={dayLabel(d, today)} selected={isSameDay(d, day)} onPress={() => setDay(d)} />
        ))}
      </ScrollView>

      <Text style={styles.label}>Time</Text>
      <View style={styles.wrap}>
        {TIME_PRESETS.map((t) => (
          <Chip key={t} label={t} selected={timeText === t} onPress={() => setTimeText(t)} />
        ))}
        <TextInput
          accessibilityLabel="Other time, 24 hour, for example 14:30"
          style={[styles.input, styles.timeInput, !isPreset && !time && timeText.length > 0 && styles.inputError]}
          value={isPreset ? "" : timeText}
          onChangeText={setTimeText}
          maxLength={5}
          keyboardType="numbers-and-punctuation"
          placeholder="Other"
          placeholderTextColor={COLORS.textMuted}
        />
      </View>
      {inPast && <Text style={styles.warn}>This time has already passed today. It will show as overdue.</Text>}

      <Text style={styles.label}>Who will do it?</Text>
      <View style={styles.wrap} accessibilityRole="radiogroup">
        <Chip label="Nobody yet" selected={assigneeId === null} onPress={() => setAssigneeId(null)} />
        {helpers.map((m) => (
          <Chip
            key={m.user.id}
            label={m.user.id === meId ? "Me" : m.user.name.split(" ")[0]}
            selected={assigneeId === m.user.id}
            onPress={() => setAssigneeId(m.user.id)}
          />
        ))}
      </View>
      <Text style={TYPE.meta}>
        {assigneeId === null
          ? "It will show as “Nobody has this yet” so someone can take it."
          : assigneeId === meId
            ? "It goes straight onto your list."
            : "They'll be asked and need to accept before it counts as theirs."}
      </Text>

      <Text style={styles.label}>Where (optional)</Text>
      {!!circle?.circle.homeAddress && (
        <View style={{ flexDirection: "row" }}>
          <Chip
            label={`At ${circle.circle.careRecipientName.split(" ")[0]}'s home`}
            selected={location === circle.circle.homeAddress}
            onPress={() => setLocation((l) => (l === circle.circle.homeAddress ? "" : circle.circle.homeAddress!))}
          />
        </View>
      )}
      <TextInput
        accessibilityLabel="Where"
        style={styles.input}
        placeholder="e.g. Ngangelizwe Clinic, Mthatha"
        placeholderTextColor={COLORS.textMuted}
        value={location}
        onChangeText={setLocation}
        maxLength={200}
      />

      <Text style={styles.label}>Instructions (optional)</Text>
      <TextInput
        accessibilityLabel="Instructions"
        style={[styles.input, styles.multiline]}
        placeholder="Dose, clinic details, what to bring…"
        placeholderTextColor={COLORS.textMuted}
        value={notes}
        onChangeText={setNotes}
        maxLength={2000}
        multiline
      />

      {problem && <Banner tone="attention" text={problem} />}
      <Button label="Save task" onPress={save} loading={saving} disabled={!circle} full style={{ marginTop: SPACE.sm }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: SPACE.xl, gap: SPACE.sm, paddingBottom: 48 },
  label: { ...TYPE.label, marginTop: SPACE.md },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm, alignItems: "center" },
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
  inputError: { borderColor: COLORS.danger },
  timeInput: { width: 92, textAlign: "center", fontFamily: FONTS.bold },
  multiline: { minHeight: TOUCH * 2, paddingTop: SPACE.md, textAlignVertical: "top" },
  warn: { fontFamily: FONTS.medium, fontSize: 14, color: COLORS.attentionText },
});
