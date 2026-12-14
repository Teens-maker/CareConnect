import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { api, ApiError, CareShift, CircleMemberInfo, CircleRole, getActiveCircleId, getSession, TaskEvent } from "../../lib/api";
import { confirm, deleteTask, errorText, notify, openMaps, openWhatsApp, runTaskAction, SAVED_HERE } from "../../lib/actions";
import { changeOrQueue } from "../../lib/queue";
import { PendingChanges } from "../../components/PendingChanges";
import {
  ago,
  askedMe,
  liftMissing,
  canComplete,
  firstName,
  isCancelled,
  isMine,
  isOpen,
  isOverdue,
  isUnassigned,
  reminderState,
  repeatLine,
  waitingOnOther,
} from "../../lib/tasks";
import { CATEGORY_META, COLORS, FONTS, formatDay, formatTime, RADIUS, roleMeta, SPACE, TOUCH, TYPE } from "../../lib/theme";
import { useToast } from "../../components/Toast";
import { Avatar, Banner, Button, Chip, IconButton, Pill } from "../../components/ui";

const EVENT_TEXT: Record<TaskEvent["type"], (e: TaskEvent) => string> = {
  CREATED: (e) => (e.message === "repeating" ? "set up this repeating task" : e.message === "lift" ? "added this lift" : "created this task"),
  ASKED: (e) => `asked ${e.message ?? "someone"}`,
  ACCEPTED: (e) => (e.message === "every repeat" ? "accepted every repeat" : "accepted"),
  DECLINED: (e) => `can't do it${e.message ? `: “${e.message}”` : ""}`,
  CLAIMED: () => "took this on",
  RELEASED: () => "handed it back",
  COMPLETED: (e) =>
    e.message?.startsWith("Not done: ")
      ? `recorded it as not done: “${e.message.slice(10)}”`
      : `recorded it as done${e.message ? `: “${e.message}”` : ""}`,
  REOPENED: () => "reopened it",
  REMINDED: (e) => `sent ${e.message ?? "them"} a reminder`,
  NOTE: (e) => `“${e.message ?? ""}”`,
  EXPIRED: () => "didn't answer in time, so it's open again",
  CANCELLED: (e) => `cancelled it${e.message ? `: “${e.message}”` : ""}`,
  ACKNOWLEDGED: () => "saw the reminder",
  AMENDED: (e) => `added a correction: “${e.message ?? ""}”`,
  EDITED: (e) => (e.message === "stopped repeating" ? "stopped it repeating" : `changed the ${e.message ?? "details"}`),
  REMINDER_SENT: () => "was sent a reminder",
  OVERDUE_ALERT: () => "had it flagged as overdue to the coordinators",
};

type Panel = null | "decline" | "pick" | "complete" | "cancel" | "amend" | "edit" | "accept" | "lift";
const LEAVE = [30, 45, 60, 90];
const leaveLabel = (m: number) => (m < 60 ? `${m} min before` : m === 60 ? "1 hour before" : "1½ hours before");

const DEADLINES = [
  { key: "none", label: "No deadline" },
  { key: "2h", label: "In 2 hours" },
  { key: "day", label: "Within a day" },
  { key: "before", label: "Day before it's due" },
] as const;

function deadlineFor(key: (typeof DEADLINES)[number]["key"], due: string): string | null {
  const now = Date.now();
  if (key === "2h") return new Date(now + 2 * 3600_000).toISOString();
  if (key === "day") return new Date(now + 24 * 3600_000).toISOString();
  if (key === "before") {
    const t = new Date(due).getTime() - 24 * 3600_000;
    return t > now + 15 * 60_000 ? new Date(t).toISOString() : null;
  }
  return null;
}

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
  const [panel, setPanel] = useState<Panel>(null);
  const [text, setText] = useState("");
  const [result, setResult] = useState<"DONE" | "NOT_DONE">("DONE");
  const [wholeSeries, setWholeSeries] = useState(false);
  const [deadline, setDeadline] = useState<(typeof DEADLINES)[number]["key"]>("none");
  const [edit, setEdit] = useState({ title: "", time: "", notes: "", source: "" });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [leave, setLeave] = useState(45);
  const [driver, setDriver] = useState<string | null>(null);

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
  const canManage = isCoordinator || shift.createdById === meId;
  const cat = CATEGORY_META[shift.category] ?? CATEGORY_META.SHIFT;
  const isMedicine = shift.category === "MEDICATION";
  const open = isOpen(shift);
  const cancelled = isCancelled(shift);
  const done = shift.status === "COMPLETED";
  const accepted = shift.ownership === "ACCEPTED" || done;
  const repeats = repeatLine(shift);
  const reminder = reminderState(shift);
  const who = (u?: { id: string; name: string } | null) => (u?.id === meId ? "you" : firstName(u?.name));
  const assigneeName = shift.assignee ? (shift.assignee.id === meId ? "You" : firstName(shift.assignee.name)) : null;

  const statusTitle = cancelled
    ? "Cancelled"
    : done
      ? shift.result === "NOT_DONE"
        ? `Not done, reported by ${who(shift.completedBy)}`
        : `Done by ${who(shift.completedBy)}`
      : isUnassigned(shift)
        ? "Nobody has this yet"
        : shift.ownership === "ASKED"
          ? shift.assignee?.id === meId
            ? "You were asked"
            : `Waiting for ${assigneeName}`
          : assigneeName === "You"
            ? "You have this"
            : `${assigneeName} has this`;
  const statusSub = cancelled
    ? shift.cancelReason ?? ""
    : done
      ? [shift.outcome, shift.completedAt ? ago(shift.completedAt) : ""].filter(Boolean).join(" · ")
      : shift.ownership === "ASKED"
        ? `Asked ${ago(shift.askedAt)} · not accepted yet${
            shift.respondBy ? ` · answer by ${formatDay(new Date(shift.respondBy))} ${formatTime(shift.respondBy)}` : ""
          }`
        : isUnassigned(shift)
          ? "Someone needs to say they'll do it"
          : "Accepted";

  function openPanel(next: Panel) {
    setText("");
    setResult("DONE");
    setWholeSeries(false);
    setDeadline("none");
    setPanel((p) => (p === next ? null : next));
  }

  async function act(action: Parameters<typeof runTaskAction>[2], extra?: Parameters<typeof runTaskAction>[3]["extra"], message?: string) {
    setBusy(true);
    await runTaskAction(circleId!, shift!, action, { toast, reload: load, extra, message });
    setBusy(false);
    setPanel(null);
    setText("");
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
      const sent = await changeOrQueue({
        circleId: circleId!,
        method: "POST",
        path: `/api/circles/${circleId}/shifts/${shift!.id}/notes`,
        body: { message: note.trim() },
        label: `Comment on “${shift!.title}”`,
        shiftId: shift!.id,
      });
      setNote("");
      toast(sent ? "Comment added for the circle." : SAVED_HERE);
      load();
    } catch (err) {
      notify("Couldn't add the comment", errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function startEdit() {
    setEdit({
      title: shift!.title,
      time: new Date(shift!.scheduledAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }),
      notes: shift!.notes ?? "",
      source: shift!.source ?? "",
    });
    setWholeSeries(false);
    setPanel((p) => (p === "edit" ? null : "edit"));
  }

  async function saveEdit() {
    const m = edit.time.trim().match(/^(\d{1,2})[:h.]?(\d{2})$/);
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return notify("Check the time", "Use a time like 08:00 or 14:30.");
    if (!edit.title.trim()) return notify("Add a title", "Say what needs doing.");
    const at = new Date(shift!.scheduledAt);
    at.setHours(Number(m[1]), Number(m[2]), 0, 0);
    const changes: Parameters<typeof api.editShift>[2] = {};
    if (edit.title.trim() !== shift!.title) changes.title = edit.title.trim();
    if (at.toISOString() !== new Date(shift!.scheduledAt).toISOString()) changes.scheduledAt = at.toISOString();
    if ((edit.notes.trim() || null) !== (shift!.notes ?? null)) changes.notes = edit.notes.trim() || null;
    if ((edit.source.trim() || null) !== (shift!.source ?? null)) changes.source = edit.source.trim() || null;
    if (Object.keys(changes).length === 0) return setPanel(null);
    setBusy(true);
    try {
      await api.editShift(circleId!, shift!, changes, wholeSeries ? "future" : "this");
      toast(wholeSeries ? "Changed this one and every later repeat." : "Changed.");
      setPanel(null);
    } catch (err) {
      notify("Couldn't save the change", errorText(err));
    } finally {
      setBusy(false);
      load();
    }
  }

  async function addLift() {
    setBusy(true);
    try {
      await api.addLift(circleId!, shift!.id, { minutesBefore: leave, assigneeId: driver });
      toast(driver ? (driver === meId ? "You're driving." : "Lift added. They've been asked.") : "Lift added. Someone can take it.");
      setPanel(null);
    } catch (err) {
      notify("Couldn't add the lift", errorText(err));
    } finally {
      setBusy(false);
      load();
    }
  }

  async function stopRepeating() {
    const ok = await confirm(
      "Stop repeating?",
      `This one stays. Later repeats of "${shift!.title}" are removed, and any someone already acted on are cancelled with their history kept.`,
      "Stop repeating"
    );
    if (!ok) return;
    try {
      await api.stopRepeating(circleId!, shift!.id, "after");
      toast("It won't repeat after this one.");
    } catch (err) {
      notify("Couldn't stop it repeating", errorText(err));
    } finally {
      load();
    }
  }

  const candidates = members.filter((m) => m.role !== "VIEWER" && m.user.id !== shift.assignee?.id);
  const seriesAskedMe = askedMe(shift, meId) && !!shift.series && shift.series.ownership === "ASKED" && shift.series.assigneeId === meId;

  // The one main action, which changes with the task's state.
  let primary: { label: string; onPress: () => void } | null = null;
  let secondary: { label: string; onPress: () => void } | null = null;
  const recordLabel = isMedicine ? "Record if given" : "Mark as done";
  if (askedMe(shift, meId)) {
    primary = { label: "Accept", onPress: () => (seriesAskedMe ? openPanel("accept") : act("accept")) };
    secondary = { label: "Can't do it", onPress: () => openPanel("decline") };
  } else if (isMine(shift, meId)) {
    primary = { label: recordLabel, onPress: () => openPanel("complete") };
    secondary = { label: "Hand it on", onPress: () => openPanel("pick") };
  } else if (isUnassigned(shift) && canEdit) {
    primary = { label: "I'll take it", onPress: () => act("claim") };
    if (isCoordinator) secondary = { label: "Ask someone", onPress: () => openPanel("pick") };
  } else if (waitingOnOther(shift, meId) && isCoordinator) {
    primary = { label: "Ask someone else", onPress: () => openPanel("pick") };
    secondary = { label: `Remind ${assigneeName}`, onPress: remind };
  } else if (open && canComplete(shift, meId, role)) {
    primary = { label: recordLabel, onPress: () => openPanel("complete") };
  } else if (done && canComplete(shift, meId, role)) {
    primary = { label: "Add a correction", onPress: () => openPanel("amend") };
    secondary = { label: "Reopen", onPress: () => act("reopen") };
  } else if (cancelled && canManage) {
    primary = { label: "Restore this task", onPress: () => act("reopen", undefined, "Restored.") };
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }} edges={["bottom"]}>
      <Stack.Screen
        options={{
          title: recipient ? `${firstName(recipient)} · Task` : "Task",
          headerRight:
            canManage && !shift.seriesId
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
        <PendingChanges shiftId={shift.id} onSent={load} />
        <View style={styles.rowWrap}>
          <Pill label={cat.label} icon={cat.icon} color={COLORS.primary} bg={COLORS.primarySoft} />
          {reminder && (
            <Pill
              label={reminder.label}
              icon={reminder.tone === "done" ? "checkmark-circle" : reminder.tone === "attention" ? "alert-circle" : "notifications-outline"}
              color={reminder.tone === "done" ? COLORS.doneText : reminder.tone === "attention" ? COLORS.attentionText : COLORS.textSecondary}
              bg={reminder.tone === "done" ? COLORS.doneBg : reminder.tone === "attention" ? COLORS.attentionBg : COLORS.surfaceMuted}
            />
          )}
        </View>
        <Text
          accessibilityRole="header"
          style={[TYPE.display, { fontSize: 25, lineHeight: 31 }, cancelled && { color: COLORS.textSecondary, textDecorationLine: "line-through" }]}
        >
          {shift.title}
        </Text>
        <Text style={[TYPE.meta, { fontSize: 16, color: isOverdue(shift) ? COLORS.attentionText : COLORS.textSecondary }]}>
          {formatDay(new Date(shift.scheduledAt))} · {formatTime(shift.scheduledAt)}
          {isOverdue(shift) ? " · overdue, no completion recorded" : ""}
        </Text>
        {!!repeats && (
          <View style={styles.repeatRow}>
            <Ionicons name="repeat" size={18} color={COLORS.primary} />
            <Text style={[TYPE.meta, { color: COLORS.primary, fontFamily: FONTS.semibold }]}>{repeats}</Text>
          </View>
        )}

        <View style={styles.card} accessibilityLabel={`${statusTitle}. ${statusSub}`}>
          <View style={styles.row}>
            {shift.assignee || done ? (
              <Avatar name={(done ? shift.completedBy?.name : shift.assignee?.name) ?? "?"} seed={done ? shift.completedBy?.id : shift.assignee?.id} size={44} />
            ) : (
              <View style={styles.nobody}>
                <Ionicons name={cancelled ? "close" : "help"} size={20} color={COLORS.attentionText} />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={TYPE.cardTitle}>{statusTitle}</Text>
              {!!statusSub && <Text style={TYPE.meta}>{statusSub}</Text>}
            </View>
          </View>
          {!cancelled && (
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
          )}
          {isMine(shift, meId) && isMedicine && !shift.acknowledgedAt && (
            <Button label="I've seen the reminder" variant="quiet" icon="eye-outline" onPress={() => act("acknowledge")} />
          )}
        </View>

        {panel === "accept" && (
          <View style={[styles.card, styles.picked]}>
            <Text style={TYPE.bodyStrong}>This task repeats ({repeats}). What are you saying yes to?</Text>
            <View style={styles.rowWrap}>
              <Button label="Every repeat" onPress={() => act("accept", { scope: "series" }, "You accepted every repeat.")} loading={busy} />
              <Button label="Just this one" variant="secondary" onPress={() => act("accept")} />
            </View>
          </View>
        )}

        {panel === "decline" && (
          <View style={[styles.card, styles.picked]}>
            <Text style={TYPE.bodyStrong}>Let the circle know why</Text>
            <TextInput
              accessibilityLabel="Reason you can't do it"
              style={styles.input}
              value={text}
              onChangeText={setText}
              placeholder="e.g. I'm working that day"
              placeholderTextColor={COLORS.textMuted}
              maxLength={300}
              autoFocus
            />
            {seriesAskedMe && (
              <View style={styles.rowWrap}>
                <Chip label="Just this one" selected={!wholeSeries} onPress={() => setWholeSeries(false)} />
                <Chip label="Every repeat" selected={wholeSeries} onPress={() => setWholeSeries(true)} />
              </View>
            )}
            <View style={styles.rowWrap}>
              <Button
                label="Send"
                onPress={() => act("decline", { reason: text.trim(), ...(wholeSeries ? { scope: "series" as const } : {}) })}
                disabled={!text.trim()}
                loading={busy}
              />
              <Button label="Back" variant="quiet" onPress={() => setPanel(null)} />
            </View>
          </View>
        )}

        {panel === "complete" && (
          <View style={[styles.card, styles.picked]}>
            <Text style={TYPE.bodyStrong}>{isMedicine ? "Was the medicine given?" : "How did it go?"}</Text>
            <View style={styles.rowWrap}>
              <Chip label={isMedicine ? "Given" : "Done"} icon="checkmark" selected={result === "DONE"} onPress={() => setResult("DONE")} />
              <Chip
                label={isMedicine ? "Not given" : "Couldn't be done"}
                icon="close"
                selected={result === "NOT_DONE"}
                onPress={() => setResult("NOT_DONE")}
              />
            </View>
            <TextInput
              accessibilityLabel={result === "NOT_DONE" ? "What happened (needed)" : "A note for the circle (optional)"}
              style={[styles.input, styles.multiline]}
              value={text}
              onChangeText={setText}
              placeholder={result === "NOT_DONE" ? "What happened, and what's next" : "Anything the next person should know (optional)"}
              placeholderTextColor={COLORS.textMuted}
              maxLength={500}
              multiline
            />
            {isMedicine && result === "NOT_DONE" && (
              <Banner tone="attention" icon="medkit-outline" text="If you're unsure about a missed or late dose, ask the clinic or pharmacist. CareConnect gives no dosing advice." />
            )}
            <View style={styles.rowWrap}>
              <Button
                label="Save"
                onPress={() =>
                  act(
                    "complete",
                    { result, ...(text.trim() ? { outcome: text.trim() } : {}) },
                    result === "NOT_DONE" ? "Recorded as not done. The circle can see why." : undefined
                  )
                }
                disabled={result === "NOT_DONE" && !text.trim()}
                loading={busy}
              />
              <Button label="Back" variant="quiet" onPress={() => setPanel(null)} />
            </View>
          </View>
        )}

        {panel === "amend" && (
          <View style={[styles.card, styles.picked]}>
            <Text style={TYPE.bodyStrong}>Add a correction</Text>
            <Text style={TYPE.meta}>It's added to the history. What was recorded first stays visible.</Text>
            <TextInput
              accessibilityLabel="Correction"
              style={[styles.input, styles.multiline]}
              value={text}
              onChangeText={setText}
              placeholder="e.g. Given at 21:40 after she woke up"
              placeholderTextColor={COLORS.textMuted}
              maxLength={500}
              multiline
              autoFocus
            />
            <View style={styles.rowWrap}>
              <Button label="Add correction" onPress={() => act("amend", { note: text.trim() })} disabled={!text.trim()} loading={busy} />
              <Button label="Back" variant="quiet" onPress={() => setPanel(null)} />
            </View>
          </View>
        )}

        {panel === "cancel" && (
          <View style={[styles.card, styles.picked]}>
            <Text style={TYPE.bodyStrong}>Why is it being cancelled?</Text>
            <TextInput
              accessibilityLabel="Reason for cancelling"
              style={styles.input}
              value={text}
              onChangeText={setText}
              placeholder="e.g. The clinic moved the appointment"
              placeholderTextColor={COLORS.textMuted}
              maxLength={300}
              autoFocus
            />
            <View style={styles.rowWrap}>
              <Button label="Cancel task" onPress={() => act("cancel", { reason: text.trim() })} disabled={!text.trim()} loading={busy} />
              <Button label="Back" variant="quiet" onPress={() => setPanel(null)} />
            </View>
          </View>
        )}

        {panel === "edit" && (
          <View style={[styles.card, styles.picked]}>
            <Text style={TYPE.bodyStrong}>Change this task</Text>
            <Text style={TYPE.label}>What</Text>
            <TextInput accessibilityLabel="Title" style={styles.input} value={edit.title} onChangeText={(v) => setEdit((e) => ({ ...e, title: v }))} maxLength={120} />
            <Text style={TYPE.label}>Time (24 hour)</Text>
            <TextInput
              accessibilityLabel="Time"
              style={[styles.input, { width: 110, fontFamily: FONTS.bold, textAlign: "center" }]}
              value={edit.time}
              onChangeText={(v) => setEdit((e) => ({ ...e, time: v }))}
              maxLength={5}
              keyboardType="numbers-and-punctuation"
            />
            <Text style={TYPE.label}>Instructions</Text>
            <TextInput
              accessibilityLabel="Instructions"
              style={[styles.input, styles.multiline]}
              value={edit.notes}
              onChangeText={(v) => setEdit((e) => ({ ...e, notes: v }))}
              maxLength={2000}
              multiline
            />
            {isMedicine && (
              <>
                <Text style={TYPE.label}>Where the instruction comes from</Text>
                <TextInput
                  accessibilityLabel="Where the instruction comes from"
                  style={styles.input}
                  value={edit.source}
                  onChangeText={(v) => setEdit((e) => ({ ...e, source: v }))}
                  placeholder="e.g. Clinic card, 2 Dec"
                  placeholderTextColor={COLORS.textMuted}
                  maxLength={200}
                />
              </>
            )}
            {!!shift.seriesId && (
              <>
                <Text style={TYPE.label}>Change</Text>
                <View style={styles.rowWrap}>
                  <Chip label="Just this one" selected={!wholeSeries} onPress={() => setWholeSeries(false)} />
                  <Chip label="This and later repeats" selected={wholeSeries} onPress={() => setWholeSeries(true)} />
                </View>
              </>
            )}
            <View style={styles.rowWrap}>
              <Button label="Save changes" onPress={saveEdit} loading={busy} />
              <Button label="Back" variant="quiet" onPress={() => setPanel(null)} />
            </View>
          </View>
        )}

        {panel === "pick" && (
          <View style={[styles.card, styles.picked, { paddingHorizontal: SPACE.sm }]}>
            <Text style={[TYPE.bodyStrong, { paddingHorizontal: SPACE.sm }]}>Who should be asked? They still need to say yes.</Text>
            {!shift.series && (
              <View style={{ paddingHorizontal: SPACE.sm, gap: SPACE.sm }}>
                <Text style={TYPE.label}>Needs an answer</Text>
                <View style={styles.rowWrap}>
                  {DEADLINES.map((d) => (
                    <Chip key={d.key} label={d.label} selected={deadline === d.key} onPress={() => setDeadline(d.key)} />
                  ))}
                </View>
              </View>
            )}
            {!!shift.series && isCoordinator && (
              <View style={[styles.rowWrap, { paddingHorizontal: SPACE.sm }]}>
                <Chip label="Just this one" selected={!wholeSeries} onPress={() => setWholeSeries(false)} />
                <Chip label="Every later repeat" selected={wholeSeries} onPress={() => setWholeSeries(true)} />
              </View>
            )}
            {candidates.map((m) => (
              <Pressable
                key={m.user.id}
                accessibilityRole="button"
                onPress={() =>
                  act(
                    "ask",
                    {
                      assigneeId: m.user.id,
                      ...(wholeSeries ? { scope: "series" as const } : {}),
                      ...(!shift.series && m.user.id !== meId ? { respondBy: deadlineFor(deadline, shift.scheduledAt) } : {}),
                    },
                    m.user.id === meId ? "It's yours now." : `Asked ${firstName(m.user.name)}.`
                  )
                }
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
          {!!shift.provider && (
            <View style={[styles.detail, styles.divider]}>
              <Ionicons name="business-outline" size={22} color={COLORS.primary} />
              <View style={{ flex: 1 }}>
                <Text style={TYPE.meta}>Clinic or doctor</Text>
                <Text style={TYPE.bodyStrong}>{shift.provider}</Text>
              </View>
            </View>
          )}
          {!!shift.transportFor && (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push({ pathname: "/task/[id]", params: { id: shift.transportFor!.id } })}
              style={({ pressed }) => [styles.detail, styles.divider, pressed && { opacity: 0.7 }]}
            >
              <Ionicons name="calendar-outline" size={22} color={COLORS.primary} />
              <View style={{ flex: 1 }}>
                <Text style={TYPE.meta}>Lift for</Text>
                <Text style={TYPE.bodyStrong}>
                  {shift.transportFor.title}, {formatDay(new Date(shift.transportFor.scheduledAt))} {formatTime(shift.transportFor.scheduledAt)}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={COLORS.primary} />
            </Pressable>
          )}
          {!!shift.source && (
            <View style={[styles.detail, styles.divider]}>
              <Ionicons name="reader-outline" size={22} color={COLORS.primary} />
              <View style={{ flex: 1 }}>
                <Text style={TYPE.meta}>Instruction from</Text>
                <Text style={TYPE.bodyStrong}>{shift.source}</Text>
              </View>
            </View>
          )}
          <View style={styles.detail}>
            <Ionicons name="document-text-outline" size={22} color={COLORS.primary} />
            <Text style={[TYPE.body, { flex: 1 }]}>{shift.notes || "No instructions added."}</Text>
          </View>
        </View>

        {shift.category === "APPOINTMENT" && (
          <>
            <Text style={[TYPE.section, { marginTop: SPACE.md }]}>Lift</Text>
            {liftMissing(shift) && (
              <Banner tone="attention" icon="car-outline" text="No lift arranged yet. Nobody has accepted driving to this appointment." />
            )}
            {(shift.transports ?? []).map((t) => (
              <Pressable
                key={t.id}
                accessibilityRole="button"
                onPress={() => router.push({ pathname: "/task/[id]", params: { id: t.id } })}
                style={({ pressed }) => [styles.liftRow, pressed && { opacity: 0.7 }]}
              >
                <Ionicons name="car-outline" size={22} color={COLORS.primary} />
                <View style={{ flex: 1 }}>
                  <Text style={TYPE.bodyStrong}>Leave at {formatTime(t.scheduledAt)}</Text>
                  <Text style={[TYPE.meta, t.ownership !== "ACCEPTED" && { color: COLORS.attentionText }]}>
                    {t.status === "COMPLETED"
                      ? `Done by ${who(t.assignee)}`
                      : t.ownership === "UNASSIGNED" || !t.assignee
                        ? "Nobody has said they'll drive"
                        : t.ownership === "ASKED"
                          ? `Asked ${who(t.assignee)}, not accepted yet`
                          : `${t.assignee.id === meId ? "You are" : `${firstName(t.assignee.name)} is`} driving`}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={COLORS.primary} />
              </Pressable>
            ))}
            {open && canEdit && !(shift.transports ?? []).length && panel !== "lift" && (
              <Button label="Add a lift" icon="car-outline" variant="secondary" onPress={() => { setDriver(null); setLeave(45); setPanel("lift"); }} />
            )}
            {panel === "lift" && (
              <View style={[styles.card, styles.picked]}>
                <Text style={TYPE.bodyStrong}>When should they leave?</Text>
                <View style={styles.rowWrap}>
                  {LEAVE.map((m) => (
                    <Chip key={m} label={leaveLabel(m)} selected={leave === m} onPress={() => setLeave(m)} />
                  ))}
                </View>
                <Text style={TYPE.bodyStrong}>Who drives?</Text>
                <View style={styles.rowWrap}>
                  <Chip label="Nobody yet" selected={driver === null} onPress={() => setDriver(null)} />
                  {members
                    .filter((m) => m.role !== "VIEWER")
                    .map((m) => (
                      <Chip key={m.user.id} label={m.user.id === meId ? "Me" : firstName(m.user.name)} selected={driver === m.user.id} onPress={() => setDriver(m.user.id)} />
                    ))}
                </View>
                <View style={styles.rowWrap}>
                  <Button label="Add lift" onPress={addLift} loading={busy} />
                  <Button label="Back" variant="quiet" onPress={() => setPanel(null)} />
                </View>
              </View>
            )}
          </>
        )}

        {canManage && open && (
          <View style={styles.rowWrap}>
            <Button label="Edit" icon="create-outline" variant="secondary" onPress={startEdit} />
            <Button label="Cancel task" icon="close-circle-outline" variant="secondary" onPress={() => openPanel("cancel")} />
            {!!shift.seriesId && <Button label="Stop repeating" icon="stop-circle-outline" variant="quiet" onPress={stopRepeating} />}
          </View>
        )}

        <Text style={[TYPE.section, { marginTop: SPACE.md }]}>Updates</Text>
        {events.map((e) => (
          <View key={e.id} style={styles.event}>
            <View
              style={[
                styles.dot,
                {
                  backgroundColor: ["DECLINED", "EXPIRED", "CANCELLED", "OVERDUE_ALERT", "NOTE", "AMENDED"].includes(e.type)
                    ? COLORS.attention
                    : e.type === "COMPLETED"
                      ? COLORS.done
                      : COLORS.primary,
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
              accessibilityLabel="Add a comment for the circle"
              style={[styles.input, { flex: 1 }]}
              value={note}
              onChangeText={setNote}
              placeholder="Add a comment, e.g. I can do the trip home"
              placeholderTextColor={COLORS.textMuted}
              maxLength={500}
              onSubmitEditing={addNote}
            />
            <IconButton icon="send" label="Send comment" tone="primary" onPress={addNote} />
          </View>
        )}
      </ScrollView>

      {primary && (
        <View style={styles.footer}>
          <Button label={primary.label} onPress={primary.onPress} loading={busy && !panel} style={{ flex: 1 }} />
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
  rowWrap: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm, alignItems: "center" },
  repeatRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  liftRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
    padding: SPACE.lg,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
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
  multiline: { minHeight: TOUCH * 2, paddingTop: SPACE.md, textAlignVertical: "top" },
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
