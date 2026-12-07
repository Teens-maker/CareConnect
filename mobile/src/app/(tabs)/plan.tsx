import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import type { CareShift } from "../../lib/api";
import { runTaskAction } from "../../lib/actions";
import { canComplete, isOpen } from "../../lib/tasks";
import { useToast } from "../../components/Toast";
import { useCircle } from "../../lib/useCircle";
import { COLORS, FONTS, isSameDay, RADIUS, SPACE, TYPE } from "../../lib/theme";
import { AddTaskButton, CircleHeader } from "../../components/CircleHeader";
import { listCard, TaskRow } from "../../components/TaskRow";
import { Banner, Button, EmptyState, IconButton, LoadingScreen, Screen } from "../../components/ui";

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function toDateParam(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export default function PlanScreen() {
  const { data, user, loading, refreshing, refresh, reload, error, canEdit, role } = useCircle();
  const toast = useToast();
  const today = startOfDay(new Date());
  const [weekOffset, setWeekOffset] = useState(0);
  const [selected, setSelected] = useState(today);

  const days = useMemo(() => {
    const first = new Date(today);
    first.setDate(first.getDate() + weekOffset * 7);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(first);
      d.setDate(first.getDate() + i);
      return d;
    });
  }, [weekOffset, today.getTime()]);

  if (loading) return <LoadingScreen />;
  if (!data) {
    return (
      <Screen onRefresh={refresh} refreshing={refreshing}>
        <Banner tone="attention" text={error?.message ?? "Couldn't load the plan."} />
        <Button label="Try again" onPress={reload} />
      </Screen>
    );
  }

  const shifts = [...data.circle.shifts].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const onDay = (d: Date) => shifts.filter((s) => isSameDay(new Date(s.scheduledAt), d));
  const agenda = onDay(selected);
  const onCheck = (s: CareShift) =>
    runTaskAction(data.circle.id, s, isOpen(s) ? "complete" : "reopen", { toast, reload });
  const flagged = (s: CareShift) => isOpen(s) && s.ownership !== "ACCEPTED";
  const unresolvedToday = agenda.filter(flagged).length;
  const monthLabel = days[0].toLocaleDateString([], { month: "long", year: "numeric" });

  return (
    <Screen
      refreshing={refreshing}
      onRefresh={refresh}
      footer={canEdit ? <AddTaskButton date={toDateParam(selected)} /> : null}
    >
      <CircleHeader recipientName={data.circle.careRecipientName} circleId={data.circle.id} />
      {error && <Banner tone="attention" text={`${error.message} This may be out of date.`} />}

      <View style={styles.monthRow}>
        <Text accessibilityRole="header" style={TYPE.display}>
          {monthLabel}
        </Text>
        <View style={styles.weekNav}>
          <IconButton icon="chevron-back" label="Previous week" onPress={() => setWeekOffset((w) => w - 1)} />
          <IconButton icon="chevron-forward" label="Next week" onPress={() => setWeekOffset((w) => w + 1)} />
        </View>
      </View>

      <View style={styles.strip} accessibilityRole="tablist">
        {days.map((d) => {
          const isSel = isSameDay(d, selected);
          const isToday = isSameDay(d, today);
          const items = onDay(d);
          const hasOpen = items.some((s) => s.status === "SCHEDULED");
          const hasFlag = items.some(flagged);
          return (
            <Pressable
              key={d.toISOString()}
              accessibilityRole="tab"
              accessibilityState={{ selected: isSel }}
              accessibilityLabel={`${d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}, ${items.length} items`}
              onPress={() => setSelected(d)}
              style={[styles.day, isSel && styles.daySelected]}
            >
              <Text style={[styles.dow, isSel && styles.onSel]}>
                {d.toLocaleDateString([], { weekday: "short" }).slice(0, 3)}
              </Text>
              <Text style={[styles.num, isSel && styles.onSel, isToday && !isSel && { color: COLORS.primary }]}>
                {d.getDate()}
              </Text>
              <View
                style={[
                  styles.dot,
                  {
                    backgroundColor:
                      items.length === 0 ? "transparent" : hasFlag ? COLORS.attention : isSel ? COLORS.onPrimary : hasOpen ? COLORS.primary : COLORS.done,
                  },
                ]}
              />
            </Pressable>
          );
        })}
      </View>

      <Text style={[TYPE.section, { marginTop: SPACE.md }]}>
        {isSameDay(selected, today)
          ? "Today"
          : selected.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}
      </Text>

      {unresolvedToday > 0 && (
        <Banner
          tone="attention"
          text={unresolvedToday === 1 ? "1 item on this day hasn't been accepted by anyone yet." : `${unresolvedToday} items on this day haven't been accepted by anyone yet.`}
        />
      )}

      {agenda.length === 0 ? (
        <EmptyState
          icon="calendar-clear-outline"
          title="Nothing planned"
          body={canEdit ? "Tap + to add an appointment, a visit or an errand for this day." : "Nothing is planned for this day."}
        />
      ) : (
        <View style={listCard.card}>
          {agenda.map((s, i) => (
            <TaskRow
              key={s.id}
              shift={s}
              meId={user?.id}
              checkable={canComplete(s, user?.id, role)}
              onCheck={onCheck}
              last={i === agenda.length - 1}
            />
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  monthRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: SPACE.sm },
  weekNav: { flexDirection: "row", gap: SPACE.sm },
  strip: { flexDirection: "row", gap: 4 },
  day: {
    flex: 1,
    minHeight: 68,
    borderRadius: RADIUS.md,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    backgroundColor: COLORS.surface,
  },
  daySelected: { backgroundColor: COLORS.primary },
  dow: { fontFamily: FONTS.semibold, fontSize: 12, color: COLORS.textSecondary },
  num: { fontFamily: FONTS.extrabold, fontSize: 18, color: COLORS.textPrimary },
  onSel: { color: COLORS.onPrimary },
  dot: { width: 6, height: 6, borderRadius: 3 },
});
