import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import type { CareShift } from "../lib/api";
import { isCancelled, isOpen, isOverdue, liftMissing, reminderState, statusLine } from "../lib/tasks";
import { CATEGORY_META, COLORS, FONTS, formatDay, formatTime, RADIUS, SPACE, TOUCH, TYPE } from "../lib/theme";
import { Avatar } from "./ui";

type Props = {
  shift: CareShift;
  meId?: string;
  checkable: boolean;
  onCheck: (shift: CareShift) => void;
  showDay?: boolean;
  last?: boolean;
};

export function openTask(shift: CareShift) {
  router.push({ pathname: "/task/[id]", params: { id: shift.id } });
}

/** One task in a list. Tap to open it; tick (when allowed) to mark it done. */
export function TaskRow({ shift, meId, checkable, onCheck, showDay, last }: Props) {
  const cancelled = isCancelled(shift);
  const done = shift.status === "COMPLETED";
  const closed = !isOpen(shift);
  const reminder = isOpen(shift) ? reminderState(shift) : null;
  const overdue = isOverdue(shift);
  const noLift = liftMissing(shift);
  const unresolved = (isOpen(shift) && shift.ownership !== "ACCEPTED") || noLift;
  const cat = CATEGORY_META[shift.category] ?? CATEGORY_META.SHIFT;
  const when = `${showDay ? formatDay(new Date(shift.scheduledAt)) + ", " : ""}${formatTime(shift.scheduledAt)}`;

  return (
    <View style={[styles.row, !last && styles.divider]}>
      {checkable && !cancelled ? (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: done }}
          accessibilityLabel={`${shift.title}, ${done ? "done" : "not done"}`}
          accessibilityHint={done ? "Marks it as not done" : "Marks it as done"}
          onPress={() => onCheck(shift)}
          style={styles.checkHit}
        >
          <View style={[styles.check, done && styles.checkDone, overdue && styles.checkOverdue]}>
            {done && <Ionicons name="checkmark" size={18} color={COLORS.onPrimary} />}
          </View>
        </Pressable>
      ) : (
        <View style={styles.checkHit} accessible={false}>
          <Ionicons
            name={cancelled ? "close-circle-outline" : done ? "checkmark-circle" : cat.icon}
            size={24}
            color={cancelled ? COLORS.textMuted : done ? COLORS.done : COLORS.primary}
          />
        </View>
      )}

      <Pressable
        accessibilityRole="button"
        accessibilityHint="Opens the task"
        onPress={() => openTask(shift)}
        style={({ pressed }) => [styles.body, pressed && { opacity: 0.6 }]}
      >
        <Text style={[TYPE.bodyStrong, closed && styles.doneTitle]}>{shift.title}</Text>
        <Text style={TYPE.meta}>
          {when} · {cat.label}
          {shift.seriesId ? " · repeats" : ""}
        </Text>
        <Text
          style={[
            styles.status,
            unresolved && { color: COLORS.attentionText },
            done && { color: COLORS.doneText },
          ]}
        >
          {overdue ? "Overdue · " : ""}
          {statusLine(shift, meId)}
          {reminder && reminder.tone !== "quiet" ? ` · ${reminder.label}` : ""}
          {noLift ? " · no lift arranged" : ""}
        </Text>
      </Pressable>

      <Pressable onPress={() => openTask(shift)} style={styles.trailing} accessible={false}>
        {shift.assignee ? (
          <Avatar name={shift.assignee.name} seed={shift.assignee.id} size={32} />
        ) : (
          <View style={styles.nobody}>
            <Ionicons name="help" size={16} color={COLORS.attentionText} />
          </View>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start", paddingVertical: SPACE.md, paddingRight: SPACE.sm },
  divider: { borderBottomWidth: 1, borderBottomColor: COLORS.divider },
  checkHit: { width: TOUCH + 8, minHeight: TOUCH, alignItems: "center", justifyContent: "flex-start", paddingTop: 2 },
  check: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: COLORS.borderStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  checkDone: { backgroundColor: COLORS.done, borderColor: COLORS.done },
  checkOverdue: { borderColor: COLORS.attention },
  body: { flex: 1, gap: 2, paddingTop: 1 },
  doneTitle: { color: COLORS.textMuted, textDecorationLine: "line-through" },
  status: { fontFamily: FONTS.semibold, fontSize: 14, lineHeight: 20, color: COLORS.textSecondary },
  trailing: { width: TOUCH, minHeight: 40, alignItems: "center", justifyContent: "flex-start" },
  nobody: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: COLORS.attention,
    alignItems: "center",
    justifyContent: "center",
  },
});

export const listCard = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: SPACE.xs,
  },
});
