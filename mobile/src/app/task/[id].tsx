import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { api, ApiError, CareShift, CircleMemberInfo, CircleRole, getActiveCircleId, getSession, TaskEvent } from "../../lib/api";
import { deleteTask, errorText, notify, openMaps, openWhatsApp, runTaskAction } from "../../lib/actions";
import { ago, askedMe, canComplete, firstName, isMine, isOpen, isOverdue, isUnassigned, waitingOnOther } from "../../lib/tasks";
import { CATEGORY_META, COLORS, FONTS, formatDay, formatTime, RADIUS, roleMeta, SPACE, TOUCH, TYPE } from "../../lib/theme";
import { useToast } from "../../components/Toast";
import { Avatar, Banner, Button, IconButton, Pill } from "../../components/ui";

const EVENT_TEXT: Record<TaskEvent["type"], (e: TaskEvent) => string> = {
  CREATED: () => "created this task",
  ASKED: (e) => `asked ${e.message ?? "someone"}`,
  ACCEPTED: () => "accepted",
  DECLINED: (e) => `can't do it${e.message ? `: “${e.message}”` : ""}`,
  CLAIMED: () => "took this on",
  RELEASED: () => "handed it back",
  COMPLETED: (e) => `marked it done${e.message ? ` (${e.message})` : ""}`,
  REOPENED: () => "marked it not done",
  REMINDED: (e) => `sent ${e.message ?? "them"} a reminder`,
  NOTE: (e) => `“${e.message ?? ""}”`,
};

export default function TaskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const toast = useToast();
  const [circleId, setCircleId] = useState<string | null>(null);
  const [shift, setShift] = useState<CareShift | null>(null);
  const [events, setEvents] = useState<TaskEvent[]>([]);
  const [members, setMembers] = useState<CircleMemberInfo[]>([]);
  const [role, setRole] = useState<CircleRole | undefined>();
  const [recipient, setRecipient] = useState("");
  const [meId, setMeId] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [cid, session] = await Promise.all([getActiveCircleId(), getSession()]);
      if (!cid || !id) return;
      setCircleId(cid);
      setMeId(session.user?.id);
      const [detail, today] = await Promise.all([api.getTask(cid, id), api.getToday(cid)]);
      setShift(detail.shift);
      setEvents(detail.events);
      setMembers(today.circle.members);
      setRole(today.currentUserRole);
      setRecipient(today.circle.careRecipientName);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 404 ? "This task no longer exists." : errorText(err));
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  if (!shift || !circleId) {
    return (
      <SafeAreaView style={styles.center} edges={["bottom"]}>
        {error ? <Banner tone="attention" text={error} /> : <ActivityIndicator color={COLORS.primary} />}
      </SafeAreaView>
    );
  }

  const canEdit = !!role && role !== "VIEWER";
  const isCoordinator = role === "COORDINATOR";
  const cat = CATEGORY_META[shift.category] ?? CATEGORY_META.SHIFT;
  const open = isOpen(shift);
  const done = !open;
  const accepted = shift.ownership === "ACCEPTED" || done;
  const assigneeName = shift.assignee ? (shift.assignee.id === meId ? "You" : firstName(shift.assignee.name)) : null;

  const statusTitle = done
    ? `Done by ${shift.completedBy?.id === meId ? "you" : firstName(shift.completedBy?.name)}`
    : isUnassigned(shift)
      ? "Nobody has this yet"
      : shift.ownership === "ASKED"
        ? shift.assignee?.id === meId
          ? "You were asked"
          : `Waiting for ${assigneeName}`
        : assigneeName === "You"
          ? "You have this"
          : `${assigneeName} has this`;
  const statusSub = done
    ? `${shift.completedAt ? ago(shift.completedAt) : ""}`
    : shift.ownership === "ASKED"
      ? `Asked ${ago(shift.askedAt)} · not accepted yet`
      : isUnassigned(shift)
        ? "Someone needs to say they'll do it"
        : "Accepted";

  async function act(action: Parameters<typeof runTaskAction>[2], extra?: { assigneeId?: string; reason?: string }, message?: string) {
    setBusy(true);
    await runTaskAction(circleId!, shift!, action, { toast, reload: load, extra, message });
    setBusy(false);
    setPicking(false);
    setDeclining(false);
    setReason("");
  }

  async function remind() {
    const name = firstName(shift!.assignee?.name);
    await openWhatsApp(
      shift!.assignee?.phone,
      `Hi ${name}, can you help with "${shift!.title}" for ${recipient} (${formatDay(new Date(shift!.scheduledAt))} ${formatTime(shift!.scheduledAt)})? Please accept or decline it in CareConnect.`
    );
    act("remind", undefined, `Reminder sent to ${name}.`);
  }

  async function addNote() {
    if (!note.trim()) return;
    setBusy(true);
    try {
      await api.addTaskNote(circleId!, shift!.id, note.trim());
      setNote("");
      toast("Note added for the circle.");
      load();
    } catch (err) {
      notify("Couldn't add the note", errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const canDelete = isCoordinator || shift.createdById === meId;
  const candidates = members.filter((m) => m.role !== "VIEWER" && m.user.id !== shift.assignee?.id);

  // The one main action, which changes with the task's state.
  let primary: { label: string; onPress: () => void } | null = null;
  let secondary: { label: string; onPress: () => void } | null = null;
  if (askedMe(shift, meId)) {
    primary = { label: "Accept", onPress: () => act("accept") };
    secondary = { label: "Can't do it", onPress: () => setDeclining(true) };
  } else if (isMine(shift, meId)) {
    primary = { label: "Mark as done", onPress: () => act("complete") };
    secondary = { label: "Hand it to someone", onPress: () => setPicking((v) => !v) };
  } else if (isUnassigned(shift) && canEdit) {
    primary = { label: "I'll take it", onPress: () => act("claim") };
    if (isCoordinator) secondary = { label: "Ask someone", onPress: () => setPicking((v) => !v) };
  } else if (waitingOnOther(shift, meId) && isCoordinator) {
    primary = { label: "Ask someone else", onPress: () => setPicking((v) => !v) };
    secondary = { label: `Remind ${assigneeName}`, onPress: remind };
  } else if (open && canComplete(shift, meId, role)) {
    primary = { label: "Mark as done", onPress: () => act("complete") };
  } else if (done && canComplete(shift, meId, role)) {
    primary = { label: "Mark as not done", onPress: () => act("reopen") };
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }} edges={["bottom"]}>
      <Stack.Screen
        options={{
          title: recipient ? `${firstName(recipient)} · Task` : "Task",
          headerRight: canDelete
            ? () => (
                <IconButton
                  icon="trash-outline"
                  label="Delete this task"
                  tone="danger"
                  onPress={async () => {
                    if (await deleteTask(circleId, shift, () => undefined)) {
                      toast("Task deleted.");
                      router.back();
                    }
                  }}
                />
              )
            : undefined,
        }}
      />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {error && <Banner tone="attention" text={error} />}
        <Pill label={cat.label} icon={cat.icon} color={COLORS.primary} bg={COLORS.primarySoft} />
        <Text accessibilityRole="header" style={[TYPE.display, { fontSize: 25, lineHeight: 31 }]}>
          {shift.title}
        </Text>
        <Text style={[TYPE.meta, { fontSize: 16, color: isOverdue(shift) ? COLORS.attentionText : COLORS.textSecondary }]}>
          {formatDay(new Date(shift.scheduledAt))} · {formatTime(shift.scheduledAt)}
          {isOverdue(shift) ? " · overdue, no completion recorded" : ""}
        </Text>

        <View style={styles.card} accessibilityLabel={`${statusTitle}. ${statusSub}`}>
          <View style={styles.row}>
            {shift.assignee || done ? (
              <Avatar name={(done ? shift.completedBy?.name : shift.assignee?.name) ?? "?"} seed={done ? shift.completedBy?.id : shift.assignee?.id} size={44} />
            ) : (
              <View style={styles.nobody}>
                <Ionicons name="help" size={20} color={COLORS.attentionText} />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={TYPE.cardTitle}>{statusTitle}</Text>
              {!!statusSub && <Text style={TYPE.meta}>{statusSub}</Text>}
            </View>
          </View>
          <View style={styles.steps} accessibilityRole="progressbar">
            {[
              { label: "Asked", on: !isUnassigned(shift) || done },
              { label: "Accepted", on: accepted },
              { label: "Done", on: done },
            ].map((step) => (
              <View key={step.label} style={{ flex: 1, gap: 6 }}>
                <View style={[styles.bar, { backgroundColor: step.on ? (done ? COLORS.done : COLORS.primary) : COLORS.border }]} />
                <Text style={[styles.stepText, step.on && { color: done ? COLORS.doneText : COLORS.primary }]}>{step.label}</Text>
              </View>
            ))}
          </View>
        </View>

        {declining && (
          <View style={[styles.card, styles.picked]}>
            <Text style={TYPE.bodyStrong}>Let the circle know why</Text>
            <TextInput
              accessibilityLabel="Reason you can't do it"
              style={styles.input}
              value={reason}
              onChangeText={setReason}
              placeholder="e.g. I'm working that day"
              placeholderTextColor={COLORS.textMuted}
              maxLength={300}
              autoFocus
            />
            <View style={styles.rowWrap}>
              <Button label="Send" onPress={() => act("decline", { reason: reason.trim() })} disabled={!reason.trim()} loading={busy} />
              <Button label="Back" variant="quiet" onPress={() => setDeclining(false)} />
            </View>
          </View>
        )}

        {picking && (
          <View style={[styles.card, styles.picked, { paddingHorizontal: SPACE.sm }]}>
            <Text style={[TYPE.bodyStrong, { paddingHorizontal: SPACE.sm }]}>Who should be asked? They still need to say yes.</Text>
            {candidates.map((m) => (
              <Pressable
                key={m.user.id}
                accessibilityRole="button"
                onPress={() => act("ask", { assigneeId: m.user.id }, m.user.id === meId ? "It's yours now." : `Asked ${firstName(m.user.name)}.`)}
                style={({ pressed }) => [styles.person, pressed && { backgroundColor: COLORS.surfaceMuted }]}
              >
                <Avatar name={m.user.name} seed={m.user.id} size={38} />
                <View style={{ flex: 1 }}>
                  <Text style={TYPE.bodyStrong}>{m.user.id === meId ? "Me" : m.user.name}</Text>
                  <Text style={TYPE.meta}>{m.user.id === meId ? "Take it yourself" : roleMeta(m.role).label}</Text>
                </View>
              </Pressable>
            ))}
            {members
              .filter((m) => m.role === "VIEWER")
              .map((m) => (
                <View key={m.user.id} style={[styles.person, { opacity: 0.55 }]} accessibilityState={{ disabled: true }}>
                  <Avatar name={m.user.name} seed={m.user.id} size={38} />
                  <View style={{ flex: 1 }}>
                    <Text style={TYPE.bodyStrong}>{m.user.name}</Text>
                    <Text style={TYPE.meta}>View only · can't be asked</Text>
                  </View>
                </View>
              ))}
          </View>
        )}

        <Text style={[TYPE.section, { marginTop: SPACE.md }]}>Details</Text>
        <View style={styles.list}>
          <View style={[styles.detail, styles.divider]}>
            <Ionicons name="calendar-outline" size={22} color={COLORS.primary} />
            <View style={{ flex: 1 }}>
              <Text style={TYPE.bodyStrong}>
                {new Date(shift.scheduledAt).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}
              </Text>
              <Text style={TYPE.meta}>{formatTime(shift.scheduledAt)}</Text>
            </View>
          </View>
          {!!shift.location && (
            <View style={[styles.detail, styles.divider]}>
              <Ionicons name="location-outline" size={22} color={COLORS.primary} />
              <View style={{ flex: 1 }}>
                <Text style={TYPE.bodyStrong}>{shift.location}</Text>
                <Pressable accessibilityRole="link" onPress={() => openMaps(shift.location!)} style={{ minHeight: 36, justifyContent: "center" }}>
                  <Text style={[TYPE.meta, { color: COLORS.primary, fontFamily: FONTS.bold }]}>Open in Maps</Text>
                </Pressable>
              </View>
            </View>
          )}
          <View style={styles.detail}>
            <Ionicons name="document-text-outline" size={22} color={COLORS.primary} />
            <Text style={[TYPE.body, { flex: 1 }]}>{shift.notes || "No instructions added."}</Text>
          </View>
        </View>

        <Text style={[TYPE.section, { marginTop: SPACE.md }]}>Updates</Text>
        {events.map((e) => (
          <View key={e.id} style={styles.event}>
            <View
              style={[
                styles.dot,
                {
                  backgroundColor:
                    e.type === "DECLINED" ? COLORS.attention : e.type === "COMPLETED" ? COLORS.done : e.type === "NOTE" ? COLORS.attention : COLORS.primary,
                },
              ]}
            />
            <View style={{ flex: 1 }}>
              <Text style={TYPE.body}>
                <Text style={{ fontFamily: FONTS.bold }}>{e.actor.id === meId ? "You" : firstName(e.actor.name)}</Text> {EVENT_TEXT[e.type]?.(e) ?? ""}
              </Text>
              <Text style={TYPE.meta}>
                {formatDay(new Date(e.createdAt))}, {formatTime(e.createdAt)}
              </Text>
            </View>
          </View>
        ))}
        {canEdit && (
          <View style={styles.noteRow}>
            <TextInput
              accessibilityLabel="Add a note for the circle"
              style={[styles.input, { flex: 1 }]}
              value={note}
              onChangeText={setNote}
              placeholder="Add a note, e.g. I can do the trip home"
              placeholderTextColor={COLORS.textMuted}
              maxLength={500}
              onSubmitEditing={addNote}
            />
            <IconButton icon="send" label="Send note" tone="primary" onPress={addNote} />
          </View>
        )}
      </ScrollView>

      {primary && (
        <View style={styles.footer}>
          <Button label={primary.label} onPress={primary.onPress} loading={busy} style={{ flex: 1 }} />
          {secondary && <Button label={secondary.label} variant="secondary" onPress={secondary.onPress} style={{ flex: 1 }} />}
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: SPACE.xl, backgroundColor: COLORS.canvas },
  content: { padding: SPACE.xl, gap: SPACE.sm, paddingBottom: 40 },
  card: {
    marginTop: SPACE.md,
    padding: SPACE.lg,
    gap: SPACE.md,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  picked: { borderColor: COLORS.primary, borderWidth: 1.5, gap: SPACE.sm },
  row: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
  rowWrap: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm },
  nobody: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: COLORS.attention,
    alignItems: "center",
    justifyContent: "center",
  },
  steps: { flexDirection: "row", gap: 6 },
  bar: { height: 6, borderRadius: 3 },
  stepText: { fontFamily: FONTS.bold, fontSize: 13, color: COLORS.textMuted },
  person: { flexDirection: "row", alignItems: "center", gap: SPACE.md, minHeight: 56, padding: SPACE.sm, borderRadius: RADIUS.md },
  list: { borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  detail: { flexDirection: "row", gap: SPACE.md, padding: SPACE.lg },
  divider: { borderBottomWidth: 1, borderBottomColor: COLORS.divider },
  event: { flexDirection: "row", gap: SPACE.md, paddingVertical: SPACE.sm },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 7 },
  noteRow: { flexDirection: "row", gap: SPACE.sm, alignItems: "center", marginTop: SPACE.sm },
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
  footer: {
    flexDirection: "row",
    gap: SPACE.sm,
    paddingHorizontal: SPACE.xl,
    paddingTop: SPACE.md,
    paddingBottom: SPACE.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
});
