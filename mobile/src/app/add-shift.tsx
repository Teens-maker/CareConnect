import { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { api, ApiError, getActiveCircleId, getSession, Repeat, ShiftCategory, TodayResponse } from "../lib/api";
import { notify } from "../lib/actions";
import { CATEGORY_META, COLORS, FONTS, isSameDay, RADIUS, SPACE, TOUCH, TYPE } from "../lib/theme";
import { Banner, Button, Chip } from "../components/ui";

const CATEGORIES: ShiftCategory[] = ["MEDICATION", "SHIFT", "APPOINTMENT", "ERRAND", "TRANSPORT"];
const LEAVE = [30, 45, 60, 90];
const leaveLabel = (m: number) => (m < 60 ? `${m} min before` : m === 60 ? "1 hour before" : "1½ hours before");
const TIME_PRESETS = ["08:00", "12:00", "14:00", "18:00", "20:00"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const UNTIL = [
  { key: "none", label: "No end date", days: 0 },
  { key: "2w", label: "2 weeks", days: 14 },
  { key: "1m", label: "1 month", days: 30 },
  { key: "3m", label: "3 months", days: 91 },
] as const;
const ANSWER_BY = [
  { key: "none", label: "No deadline" },
  { key: "2h", label: "In 2 hours" },
  { key: "day", label: "Within a day" },
  { key: "before", label: "Day before" },
] as const;

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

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
  const [source, setSource] = useState("");
  const [provider, setProvider] = useState("");
  const [needsLift, setNeedsLift] = useState(false);
  const [leave, setLeave] = useState(45);
  // null = nobody yet
  const [driver, setDriver] = useState<string | null>(null);
  const [repeat, setRepeat] = useState<"none" | "DAILY" | "WEEKLY">("none");
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [until, setUntil] = useState<(typeof UNTIL)[number]["key"]>("none");
  const [answerBy, setAnswerBy] = useState<(typeof ANSWER_BY)[number]["key"]>("none");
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
  const askingSomeone = !!assigneeId && assigneeId !== meId;
  const chosenDays = weekdays.length ? weekdays : [day.getDay()];

  function repeatPayload(): Repeat | null {
    if (repeat === "none") return null;
    const u = UNTIL.find((x) => x.key === until)!;
    const end = u.days ? new Date(day.getFullYear(), day.getMonth(), day.getDate() + u.days) : null;
    return { frequency: repeat, weekdays: repeat === "WEEKLY" ? chosenDays : undefined, until: end ? ymd(end) : null };
  }

  function respondByIso(): string | null {
    if (!askingSomeone || repeat !== "none" || !scheduled) return null;
    const now = Date.now();
    if (answerBy === "2h") return new Date(now + 2 * 3600_000).toISOString();
    if (answerBy === "day") return new Date(now + 24 * 3600_000).toISOString();
    if (answerBy === "before") {
      const t = scheduled.getTime() - 24 * 3600_000;
      return t > now + 15 * 60_000 ? new Date(t).toISOString() : null;
    }
    return null;
  }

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
        source: category === "MEDICATION" ? source.trim() || undefined : undefined,
        provider: category === "APPOINTMENT" ? provider.trim() || undefined : undefined,
        transport: category === "APPOINTMENT" && needsLift && repeat === "none" ? { minutesBefore: leave, assigneeId: driver } : null,
        repeat: repeatPayload(),
        respondBy: respondByIso(),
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

      <Text style={styles.label}>Repeat</Text>
      <View style={styles.wrap} accessibilityRole="radiogroup">
        <Chip label="Once" selected={repeat === "none"} onPress={() => setRepeat("none")} />
        <Chip label="Every day" icon="repeat" selected={repeat === "DAILY"} onPress={() => setRepeat("DAILY")} />
        <Chip label="On certain days" icon="calendar-outline" selected={repeat === "WEEKLY"} onPress={() => setRepeat("WEEKLY")} />
      </View>
      {repeat === "WEEKLY" && (
        <View style={styles.wrap}>
          {WEEKDAYS.map((w, i) => (
            <Chip
              key={w}
              label={w}
              selected={chosenDays.includes(i)}
              onPress={() => setWeekdays((cur) => {
                const base = cur.length ? cur : [day.getDay()];
                return base.includes(i) ? base.filter((d) => d !== i) : [...base, i];
              })}
            />
          ))}
        </View>
      )}
      {repeat !== "none" && (
        <>
          <Text style={styles.label}>For how long?</Text>
          <View style={styles.wrap}>
            {UNTIL.map((u) => (
              <Chip key={u.key} label={u.label} selected={until === u.key} onPress={() => setUntil(u.key)} />
            ))}
          </View>
          <Text style={TYPE.meta}>Each repeat shows up as its own task. You can change one, or this and later ones, at any time.</Text>
        </>
      )}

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
            : repeat !== "none"
              ? "They'll be asked once, and can accept every repeat or just one."
              : "They'll be asked and need to accept before it counts as theirs."}
      </Text>
      {askingSomeone && repeat === "none" && (
        <>
          <Text style={styles.label}>Needs an answer</Text>
          <View style={styles.wrap}>
            {ANSWER_BY.map((a) => (
              <Chip key={a.key} label={a.label} selected={answerBy === a.key} onPress={() => setAnswerBy(a.key)} />
            ))}
          </View>
          {answerBy !== "none" && <Text style={TYPE.meta}>If they haven't answered by then, it goes back to “Nobody yet” and you're told.</Text>}
        </>
      )}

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

      {category === "APPOINTMENT" && (
        <>
          <Text style={styles.label}>Clinic or doctor (optional)</Text>
          <TextInput
            accessibilityLabel="Clinic or doctor"
            style={styles.input}
            placeholder="e.g. Dr Naidoo, Frere Hospital eye clinic"
            placeholderTextColor={COLORS.textMuted}
            value={provider}
            onChangeText={setProvider}
            maxLength={200}
          />
          {repeat === "none" && (
            <>
              <Text style={styles.label}>Does someone need to drive?</Text>
              <View style={styles.wrap} accessibilityRole="radiogroup">
                <Chip label="No lift needed" selected={!needsLift} onPress={() => setNeedsLift(false)} />
                <Chip label="Needs a lift" icon="car-outline" selected={needsLift} onPress={() => setNeedsLift(true)} />
              </View>
              {needsLift && (
                <>
                  <Text style={styles.label}>Leave</Text>
                  <View style={styles.wrap}>
                    {LEAVE.map((m) => (
                      <Chip key={m} label={leaveLabel(m)} selected={leave === m} onPress={() => setLeave(m)} />
                    ))}
                  </View>
                  <Text style={styles.label}>Who drives?</Text>
                  <View style={styles.wrap}>
                    <Chip label="Nobody yet" selected={driver === null} onPress={() => setDriver(null)} />
                    {helpers.map((m) => (
                      <Chip
                        key={m.user.id}
                        label={m.user.id === meId ? "Me" : m.user.name.split(" ")[0]}
                        selected={driver === m.user.id}
                        onPress={() => setDriver(m.user.id)}
                      />
                    ))}
                  </View>
                  <Text style={TYPE.meta}>The lift becomes its own task. Until someone accepts it, the appointment shows “No lift arranged yet”.</Text>
                </>
              )}
            </>
          )}
        </>
      )}

      {category === "MEDICATION" && (
        <>
          <Text style={styles.label}>Where is this instruction from? (optional)</Text>
          <TextInput
            accessibilityLabel="Where the instruction comes from"
            style={styles.input}
            placeholder="e.g. Clinic card, 2 Dec"
            placeholderTextColor={COLORS.textMuted}
            value={source}
            onChangeText={setSource}
            maxLength={200}
          />
          <Text style={TYPE.meta}>CareConnect only reminds. It never gives dosing advice; ask the clinic or pharmacist.</Text>
        </>
      )}

      <Text style={styles.label}>Instructions (optional)</Text>
      <TextInput
        accessibilityLabel="Instructions"
        style={[styles.input, styles.multiline]}
        placeholder={category === "APPOINTMENT" ? "What to bring: clinic card, ID, medicines…" : "Dose, clinic details, what to bring…"}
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
