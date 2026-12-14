import { useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { changeOrQueue } from "../lib/queue";
import { api, ApiError, HandoffMood } from "../lib/api";
import { notify } from "../lib/actions";
import { useCircle } from "../lib/useCircle";
import { COLORS, FONTS, formatDay, formatTime, isSameDay, MOOD_META, RADIUS, SPACE, TOUCH, TYPE } from "../lib/theme";
import { Avatar, Banner, Button, Chip, EmptyState, LoadingScreen, Pill } from "../components/ui";

const MOODS: HandoffMood[] = ["GOOD", "FAIR", "NEEDS_ATTENTION"];
const MAX = 2000;

export default function CareLogScreen() {
  const { data, loading, reload, error, canEdit } = useCircle();
  const [summary, setSummary] = useState("");
  const [mood, setMood] = useState<HandoffMood>("GOOD");
  const [filter, setFilter] = useState<"ALL" | HandoffMood>("ALL");
  const [posting, setPosting] = useState(false);

  if (loading) return <LoadingScreen />;

  async function post() {
    if (!data || !summary.trim()) return;
    setPosting(true);
    try {
      const sent = await changeOrQueue({
        circleId: data.circle.id,
        method: "POST",
        path: `/api/circles/${data.circle.id}/handoffs`,
        body: { summary: summary.trim(), mood },
        label: `Care update: “${summary.trim().slice(0, 40)}${summary.trim().length > 40 ? "…" : ""}”`,
      });
      if (!sent) notify("Saved on this phone", "No signal right now. Your update is not yet synced and will send when you're back online.");
      setSummary("");
      setMood("GOOD");
      reload();
    } catch (err) {
      notify("Couldn't post the update", err instanceof ApiError ? err.message : "Please try again.");
    } finally {
      setPosting(false);
    }
  }

  const notes = (data?.circle.handoffNotes ?? []).filter((n) => filter === "ALL" || (n.mood ?? "GOOD") === filter);
  const now = new Date();

  return (
    <ScrollView style={{ backgroundColor: COLORS.canvas }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {error && <Banner tone="attention" text={`${error.message} This may be out of date.`} />}

      {canEdit && data && (
        <View style={styles.composer}>
          <Text style={TYPE.cardTitle}>How is {data.circle.careRecipientName.split(" ")[0]} today?</Text>
          <View style={styles.wrap} accessibilityRole="radiogroup">
            {MOODS.map((m) => (
              <Chip key={m} label={MOOD_META[m].label} icon={MOOD_META[m].icon} selected={mood === m} onPress={() => setMood(m)} />
            ))}
          </View>
          <TextInput
            accessibilityLabel="Update for the family"
            style={styles.input}
            placeholder="Meals, mood, anything the next person should know…"
            placeholderTextColor={COLORS.textMuted}
            value={summary}
            onChangeText={setSummary}
            maxLength={MAX}
            multiline
          />
          <Button label="Post update" icon="send" onPress={post} loading={posting} disabled={!summary.trim()} />
        </View>
      )}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: SPACE.sm }}>
        <Chip label="All" selected={filter === "ALL"} onPress={() => setFilter("ALL")} />
        {MOODS.map((m) => (
          <Chip key={m} label={MOOD_META[m].label} selected={filter === m} onPress={() => setFilter(m)} />
        ))}
      </ScrollView>

      {notes.length === 0 ? (
        <EmptyState icon="chatbubbles-outline" title="No updates yet" body="Updates posted by the family will show here." />
      ) : (
        notes.map((n) => {
          const meta = MOOD_META[n.mood ?? "GOOD"] ?? MOOD_META.GOOD;
          const at = new Date(n.createdAt);
          return (
            <View key={n.id} style={styles.note}>
              <View style={styles.noteTop}>
                <Avatar name={n.author.name} seed={n.author.id} size={36} />
                <View style={{ flex: 1 }}>
                  <Text style={TYPE.bodyStrong}>{n.author.name}</Text>
                  <Text style={TYPE.meta}>
                    {isSameDay(at, now) ? "Today" : formatDay(at)}, {formatTime(n.createdAt)}
                  </Text>
                </View>
                <Pill label={meta.label} icon={meta.icon} color={meta.color} bg={meta.bg} />
              </View>
              <Text style={TYPE.body}>{n.summary}</Text>
            </View>
          );
        })
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: SPACE.xl, gap: SPACE.md, paddingBottom: 40 },
  composer: {
    gap: SPACE.md,
    padding: SPACE.lg,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm },
  input: {
    minHeight: TOUCH * 2,
    padding: SPACE.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surfaceMuted,
    textAlignVertical: "top",
    fontFamily: FONTS.regular,
    fontSize: 16,
    color: COLORS.textPrimary,
  },
  note: {
    gap: SPACE.sm,
    padding: SPACE.lg,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  noteTop: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
});
