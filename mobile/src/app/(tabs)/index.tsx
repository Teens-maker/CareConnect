import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import type { CareShift } from "../../lib/api";
import { openDirections, openWhatsApp, runTaskAction, checkTask } from "../../lib/actions";
import { useCircle } from "../../lib/useCircle";
import { greetingFor, useGreetingLanguage, useSetupHidden } from "../../lib/settings";
import { dismissPushPrompt, enablePush, pushState, PushState } from "../../lib/notifications";
import {
  ago,
  askedMe,
  canComplete,
  collapseRepeats,
  liftMissing,
  firstName,
  isMine,
  isOpen,
  isOverdue,
  isUnassigned,
  statusLine,
  waitingOnOther,
} from "../../lib/tasks";
import { CATEGORY_META, COLORS, FONTS, formatDay, formatTime, isSameDay, MOOD_META, RADIUS, SPACE, TYPE } from "../../lib/theme";
import { AddTaskButton, CircleHeader, SyncStatus } from "../../components/CircleHeader";
import { PendingChanges } from "../../components/PendingChanges";
import { listCard, openTask, TaskRow } from "../../components/TaskRow";
import { useToast } from "../../components/Toast";
import { Avatar, Banner, Button, Card, LoadingScreen, Screen, SectionHeader } from "../../components/ui";

type Hero =
  | { kind: "answer"; shift: CareShift }
  | { kind: "waiting"; shift: CareShift }
  | { kind: "overdue"; shift: CareShift }
  | { kind: "next"; shift: CareShift }
  | { kind: "open"; shift: CareShift };

const HERO_LABEL: Record<Hero["kind"], { text: string; icon: keyof typeof Ionicons.glyphMap }> = {
  answer: { text: "Waiting for your answer", icon: "help-circle-outline" },
  waiting: { text: "Waiting on an answer", icon: "time-outline" },
  overdue: { text: "Overdue", icon: "alert-circle-outline" },
  next: { text: "Next for you", icon: "time-outline" },
  open: { text: "Nobody has this yet", icon: "hand-left-outline" },
};

function whenText(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const day = isSameDay(d, today) ? "Today" : isSameDay(d, tomorrow) ? "Tomorrow" : formatDay(d);
  return `${day} ${formatTime(iso)}`;
}

export default function TodayScreen() {
  const { data, user, loading, refreshing, refresh, reload, error, updatedAt, syncing, role, canEdit } = useCircle();
  const toast = useToast();
  const [language] = useGreetingLanguage();
  const meId = user?.id;
  const [push, setPush] = useState<PushState>("unsupported");
  const [setupHidden, hideSetup] = useSetupHidden(data?.circle.id);

  // Keep this phone's push token up to date, and offer to turn notifications on once.
  useEffect(() => {
    if (!user) return;
    pushState().then((state) => {
      setPush(state);
      if (state === "on") enablePush(false);
    });
  }, [user]);

  const view = useMemo(() => {
    if (!data) return null;
    const now = new Date();
    const soon = new Date(now.getTime() + 3 * 24 * 3600 * 1000);
    const shifts = [...data.circle.shifts].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
    const open = shifts.filter(isOpen);
    const isToday = (s: CareShift) => isSameDay(new Date(s.scheduledAt), now);
    const coordinating = role === "COORDINATOR";

    let hero: Hero | null = null;
    const firstOf = (pred: (s: CareShift) => boolean) => open.find(pred);
    const answer = firstOf((s) => askedMe(s, meId));
    const waiting = firstOf(
      (s) => waitingOnOther(s, meId) && (coordinating || s.createdById === meId) && new Date(s.scheduledAt) <= soon
    );
    const overdueMine = firstOf((s) => isMine(s, meId) && isOverdue(s, now));
    const nextMine = firstOf((s) => isMine(s, meId) && isToday(s) && !isOverdue(s, now));
    const unassignedSoon = firstOf((s) => isUnassigned(s) && new Date(s.scheduledAt) <= soon);
    if (answer) hero = { kind: "answer", shift: answer };
    else if (waiting) hero = { kind: "waiting", shift: waiting };
    else if (overdueMine) hero = { kind: "overdue", shift: overdueMine };
    else if (nextMine) hero = { kind: "next", shift: nextMine };
    else if (unassignedSoon && canEdit) hero = { kind: "open", shift: unassignedSoon };

    const heroId = hero?.shift.id;
    const overdue = open.filter((s) => isOverdue(s, now) && s.id !== heroId);
    const today = shifts.filter(
      (s) => isToday(s) && !isOverdue(s, now) && s.id !== heroId && !isUnassigned(s) && s.status !== "CANCELLED"
    );
    const unassigned = collapseRepeats(
      open.filter((s) => isUnassigned(s) && !isOverdue(s, now) && s.id !== heroId && new Date(s.scheduledAt) <= soon)
    );
    const needsMe = open.filter((s) => askedMe(s, meId) || (isMine(s, meId) && (isOverdue(s, now) || isToday(s)))).length;

    // Who has accepted work in the next 7 days.
    const weekEnd = new Date(now.getTime() + 7 * 24 * 3600 * 1000);
    const counts = new Map<string, { id: string; name: string; count: number }>();
    for (const m of data.circle.members) {
      if (m.role !== "VIEWER") counts.set(m.user.id, { id: m.user.id, name: m.user.name, count: 0 });
    }
    for (const s of open) {
      if (s.ownership === "ACCEPTED" && s.assignee && new Date(s.scheduledAt) <= weekEnd) {
        const c = counts.get(s.assignee.id);
        if (c) c.count++;
      }
    }
    const people = [...counts.values()].sort((a, b) => (a.id === meId ? -1 : b.id === meId ? 1 : b.count - a.count));
    const weekAhead = new Date(now.getTime() + 7 * 24 * 3600 * 1000);
    const needLift = collapseRepeats(open.filter((s) => liftMissing(s) && new Date(s.scheduledAt) <= weekAhead)).slice(0, 3);
    return { hero, overdue, today, unassigned, needsMe, people, needLift };
  }, [data, meId, role, canEdit]);

  if (loading) return <LoadingScreen />;
  if (!data || !view) {
    return (
      <Screen onRefresh={refresh} refreshing={refreshing}>
        <Banner tone="attention" text={error?.message ?? "Couldn't load your care circle."} />
        <Button label="Try again" onPress={reload} />
      </Screen>
    );
  }

  const circleId = data.circle.id;
  const act = (s: CareShift, action: Parameters<typeof runTaskAction>[2], message?: string) =>
    runTaskAction(circleId, s, action, { toast, reload, message });
  const onCheck = (s: CareShift) => checkTask(circleId, s, { toast, reload });
  const { hero } = view;
  const n = view.needsMe;
  const headline =
    n === 0 ? "Nothing needs you right now" : n === 1 ? "1 thing needs you today" : `${n} things need you today`;
  const latest = data.circle.handoffNotes[0];
  const latestMood = latest ? MOOD_META[latest.mood ?? "GOOD"] ?? MOOD_META.GOOD : null;

  const isCoordinator = role === "COORDINATOR";
  const openCircle = (params: Record<string, string>) => router.push({ pathname: "/(tabs)/circle", params });
  const setupSteps = [
    { label: "Create the circle", hint: "", done: true, go: () => {} },
    {
      label: "Add the first task",
      hint: "A visit, medicine, an errand or an appointment",
      done: data.circle.shifts.length > 0,
      go: () => router.push("/add-shift"),
    },
    {
      label: "Invite family",
      hint: "Send a code on WhatsApp or SMS",
      done: data.circle.members.length > 1 || data.circle.invites.length > 0,
      go: () => openCircle({ invite: "1" }),
    },
    {
      label: `Add ${firstName(data.circle.careRecipientName)}'s home address`,
      hint: "So everyone can find the house, or tell an ambulance",
      done: !!data.circle.homeAddress,
      go: () => openCircle({ home: "1" }),
    },
    {
      label: "Add an emergency contact",
      hint: "A neighbour, doctor or clinic",
      done: data.circle.contacts.length > 0,
      go: () => openCircle({ contact: "1" }),
    },
  ];
  const setupDone = setupSteps.filter((x) => x.done).length;
  const setup =
    isCoordinator && setupHidden === false && setupDone < setupSteps.length ? { steps: setupSteps, done: setupDone } : null;

  const quick: { label: string; icon: keyof typeof Ionicons.glyphMap; go: () => void }[] = [
    ...(isCoordinator ? [{ label: "Invite family", icon: "person-add-outline" as const, go: () => openCircle({ invite: "1" }) }] : []),
    ...(canEdit ? [{ label: "Post an update", icon: "chatbubble-ellipses-outline" as const, go: () => router.push("/care-log") }] : []),
    { label: "Join with a code", icon: "key-outline", go: () => router.push({ pathname: "/circle-setup", params: { mode: "join" } }) },
  ];

  async function remind(s: CareShift) {
    const name = firstName(s.assignee?.name);
    await openWhatsApp(
      s.assignee?.phone,
      `Hi ${name}, can you help with "${s.title}" for ${data!.circle.careRecipientName} (${whenText(s.scheduledAt)})? Please accept or decline it in CareConnect.`
    );
    await act(s, "remind", `Reminder sent to ${name}.`);
  }

  return (
    <Screen refreshing={refreshing} onRefresh={refresh} footer={canEdit ? <AddTaskButton /> : null}>
      <CircleHeader recipientName={data.circle.careRecipientName} circleId={circleId} />

      {error && (
        <Banner
          tone="attention"
          icon={error.isOffline ? "cloud-offline-outline" : undefined}
          text={
            error.isOffline
              ? `No signal right now. You're seeing what was loaded${updatedAt ? " at " + formatTime(updatedAt.toISOString()) : ""}. Task updates, comments and shopping you do now wait on this phone and send when you're back online.`
              : `${error.message} This may be out of date.`
          }
        />
      )}

      <View style={{ marginTop: SPACE.xs, gap: 2 }}>
        <View style={styles.greetRow}>
          <Text style={[TYPE.meta, { fontSize: 16, flexShrink: 1 }]}>
            {greetingFor(language)}, {firstName(user?.name)}
          </Text>
          <SyncStatus updatedAt={updatedAt} offline={!!error?.isOffline} syncing={syncing} />
        </View>
        <Text accessibilityRole="header" style={TYPE.display}>
          {headline}
        </Text>
      </View>

      {push === "ask" && (
        <View style={styles.pushCard}>
          <Ionicons name="notifications-outline" size={24} color={COLORS.primary} />
          <View style={{ flex: 1, gap: SPACE.sm }}>
            <Text style={TYPE.cardTitle}>Know when family needs you</Text>
            <Text style={TYPE.meta}>Get a notification when you're asked to help or someone asks for help. No care details show on your lock screen.</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm }}>
              <Button
                label="Turn on"
                onPress={async () => {
                  const problem = await enablePush(true);
                  setPush(problem ? "off" : "on");
                  toast(problem ?? "Notifications are on.");
                }}
              />
              <Button
                label="Not now"
                variant="quiet"
                onPress={() => {
                  dismissPushPrompt();
                  setPush("off");
                }}
              />
            </View>
          </View>
        </View>
      )}

      {hero ? (
        <View style={styles.hero}>
          <View style={styles.heroLabelRow}>
            <Ionicons name={HERO_LABEL[hero.kind].icon} size={16} color={COLORS.onPrimaryMuted} />
            <Text style={styles.heroLabel}>{HERO_LABEL[hero.kind].text}</Text>
          </View>
          <Pressable accessibilityRole="link" onPress={() => openTask(hero.shift)}>
            <Text style={styles.heroTitle}>
              {hero.shift.title}, {whenText(hero.shift.scheduledAt)}
            </Text>
          </Pressable>
          <Text style={styles.heroMeta}>
            {hero.kind === "answer"
              ? `You were asked ${ago(hero.shift.askedAt)}. Say yes, or let the circle know you can't.`
              : hero.kind === "waiting"
              ? `You asked ${firstName(hero.shift.assignee?.name)} ${ago(hero.shift.askedAt)}. Not accepted yet, so nobody has this.`
              : hero.kind === "open"
                ? `${(CATEGORY_META[hero.shift.category] ?? CATEGORY_META.SHIFT).label}. Nobody has said they'll do it.`
                : `${(CATEGORY_META[hero.shift.category] ?? CATEGORY_META.SHIFT).label} · ${statusLine(hero.shift, meId)}`}
          </Text>
          <View style={styles.heroActions}>
            {hero.kind === "answer" && (
              <>
                <Button label="Accept" icon="checkmark" variant="onPrimary" onPress={() => act(hero.shift, "accept")} />
                <Button label="Can't do it" variant="outlineOnPrimary" onPress={() => openTask(hero.shift)} />
              </>
            )}
            {hero.kind === "waiting" && (
              <>
                <Button label={`Remind ${firstName(hero.shift.assignee?.name)}`} icon="logo-whatsapp" variant="onPrimary" onPress={() => remind(hero.shift)} />
                <Button label="Ask someone else" variant="outlineOnPrimary" onPress={() => openTask(hero.shift)} />
              </>
            )}
            {(hero.kind === "overdue" || hero.kind === "next") && (
              <>
                <Button label="Mark as done" icon="checkmark" variant="onPrimary" onPress={() => act(hero.shift, "complete")} />
                <Button label="Details" variant="outlineOnPrimary" onPress={() => openTask(hero.shift)} />
              </>
            )}
            {hero.kind === "open" && (
              <>
                <Button label="I'll take it" icon="hand-left-outline" variant="onPrimary" onPress={() => act(hero.shift, "claim")} />
                <Button label="Details" variant="outlineOnPrimary" onPress={() => openTask(hero.shift)} />
              </>
            )}
          </View>
        </View>
      ) : (
        <Card style={styles.calm}>
          <Ionicons name="checkmark-done-outline" size={26} color={COLORS.done} />
          <View style={{ flex: 1 }}>
            <Text style={TYPE.cardTitle}>You're up to date</Text>
            <Text style={TYPE.meta}>Nothing of yours is due, overdue or waiting for an answer.</Text>
          </View>
        </Card>
      )}

      <PendingChanges onSent={reload} />

      {setup && (
        <View style={styles.setup}>
          <View style={styles.setupTop}>
            <View style={{ flex: 1 }}>
              <Text style={TYPE.cardTitle}>Get {firstName(data.circle.careRecipientName)}'s circle ready</Text>
              <Text style={TYPE.meta}>
                {setup.done} of {setup.steps.length} done
              </Text>
            </View>
            <Button label="Hide" variant="quiet" onPress={hideSetup} />
          </View>
          <View style={styles.progressTrack} accessibilityLabel={`${setup.done} of ${setup.steps.length} steps done`}>
            <View style={[styles.progressFill, { width: `${(setup.done / setup.steps.length) * 100}%` }]} />
          </View>
          {setup.steps.filter((step) => !step.done).map((step) => (
            <Pressable
              key={step.label}
              accessibilityRole="button"
              accessibilityLabel={`${step.label}. ${step.hint}`}
              onPress={step.go}
              style={({ pressed }) => [styles.setupRow, pressed && { opacity: 0.7 }]}
            >
              <Ionicons name="ellipse-outline" size={24} color={COLORS.borderStrong} />
              <View style={{ flex: 1 }}>
                <Text style={TYPE.bodyStrong}>{step.label}</Text>
                <Text style={TYPE.meta}>{step.hint}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={COLORS.primary} />
            </Pressable>
          ))}
        </View>
      )}

      <View style={styles.quickRow}>
        {quick.map((q) => (
          <Pressable
            key={q.label}
            accessibilityRole="button"
            accessibilityLabel={q.label}
            onPress={q.go}
            style={({ pressed }) => [styles.quick, pressed && { backgroundColor: COLORS.primarySoft }]}
          >
            <View style={styles.quickIcon}>
              <Ionicons name={q.icon} size={22} color={COLORS.primary} />
            </View>
            <Text style={styles.quickText}>{q.label}</Text>
          </Pressable>
        ))}
      </View>

      {view.needLift.map((s) => (
        <Pressable
          key={`lift-${s.id}`}
          accessibilityRole="button"
          accessibilityLabel={`No lift arranged yet for ${s.title}, ${whenText(s.scheduledAt)}`}
          onPress={() => openTask(s)}
          style={({ pressed }) => [styles.homeRow, styles.flagRow, pressed && { opacity: 0.8 }]}
        >
          <View style={[styles.quickIcon, { backgroundColor: COLORS.attentionBg }]}>
            <Ionicons name="car-outline" size={20} color={COLORS.attentionText} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={TYPE.bodyStrong}>No lift arranged yet</Text>
            <Text style={TYPE.meta} numberOfLines={1}>
              {s.title}, {whenText(s.scheduledAt)}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={COLORS.attentionText} />
        </Pressable>
      ))}

      {canEdit && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Shopping list, ${data.shoppingOpen ?? 0} to buy`}
          onPress={() => router.push("/shopping")}
          style={({ pressed }) => [styles.homeRow, pressed && { backgroundColor: COLORS.primarySoft }]}
        >
          <View style={styles.quickIcon}>
            <Ionicons name="cart-outline" size={20} color={COLORS.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={TYPE.bodyStrong}>Shopping list</Text>
            <Text style={TYPE.meta}>
              {data.shoppingOpen ? `${data.shoppingOpen} ${data.shoppingOpen === 1 ? "thing" : "things"} to buy` : "Nothing to buy right now"}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={COLORS.primary} />
        </Pressable>
      )}

      {!!data.circle.homeAddress && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Directions to ${firstName(data.circle.careRecipientName)}'s home, ${data.circle.homeAddress}`}
          onPress={() => openDirections(data.circle.homeAddress!)}
          style={({ pressed }) => [styles.homeRow, pressed && { backgroundColor: COLORS.primarySoft }]}
        >
          <View style={styles.quickIcon}>
            <Ionicons name="home" size={20} color={COLORS.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={TYPE.bodyStrong}>{firstName(data.circle.careRecipientName)}'s home</Text>
            <Text style={TYPE.meta} numberOfLines={1}>
              {data.circle.homeAddress}
            </Text>
          </View>
          <View style={styles.directions}>
            <Ionicons name="navigate" size={16} color={COLORS.primary} />
            <Text style={styles.directionsText}>Directions</Text>
          </View>
        </Pressable>
      )}

      {view.people.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: SPACE.sm }}
          accessibilityLabel="Who is doing what in the next 7 days"
        >
          {view.people.map((p) => (
            <View key={p.id} style={styles.personChip}>
              <Avatar name={p.name} seed={p.id} size={26} />
              <Text style={styles.personText}>
                {p.id === meId ? `You · ${p.count} this week` : `${firstName(p.name)} ${p.count}`}
              </Text>
            </View>
          ))}
        </ScrollView>
      )}

      {view.overdue.length > 0 && (
        <>
          <SectionHeader title="Overdue" count={view.overdue.length} />
          {view.overdue.map((s) => {
            const checkable = canComplete(s, meId, role);
            return (
              <View key={s.id} style={styles.overdueCard}>
                <View style={styles.overdueIcon}>
                  <Ionicons name="alert-circle-outline" size={22} color={COLORS.attention} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Pressable onPress={() => openTask(s)} accessibilityRole="link">
                    <Text style={TYPE.cardTitle}>{s.title}</Text>
                  </Pressable>
                  <Text style={[TYPE.meta, { color: COLORS.attentionText }]}>
                    Was due {whenText(s.scheduledAt)} · no completion recorded
                  </Text>
                  <Text style={TYPE.meta}>{statusLine(s, meId)}</Text>
                  {checkable && (
                    <Button label="Mark as done" onPress={() => act(s, "complete")} style={{ alignSelf: "flex-start", marginTop: SPACE.sm }} />
                  )}
                </View>
              </View>
            );
          })}
        </>
      )}

      <SectionHeader
        title={`Today · ${formatDay(new Date())}`}
        action={<Button label="Plan" variant="quiet" onPress={() => router.push("/(tabs)/plan")} />}
      />
      {view.today.length === 0 ? (
        <Text style={TYPE.meta}>Nothing else planned for today.</Text>
      ) : (
        <View style={listCard.card}>
          {view.today.map((s, i) => (
            <TaskRow
              key={s.id}
              shift={s}
              meId={meId}
              checkable={canComplete(s, meId, role)}
              onCheck={onCheck}
              last={i === view.today.length - 1}
            />
          ))}
        </View>
      )}

      {view.unassigned.length > 0 && (
        <>
          <SectionHeader title="Nobody has this yet" count={view.unassigned.length} />
          {view.unassigned.slice(0, 5).map((s) => (
            <View key={s.id} style={styles.openCard}>
              <Pressable onPress={() => openTask(s)} accessibilityRole="link" style={{ gap: 2 }}>
                <Text style={TYPE.cardTitle}>{s.title}</Text>
                <Text style={TYPE.meta}>
                  {whenText(s.scheduledAt)} · {(CATEGORY_META[s.category] ?? CATEGORY_META.SHIFT).label}
                </Text>
                {!!s.notes && (
                  <Text style={TYPE.meta} numberOfLines={1}>
                    {s.notes}
                  </Text>
                )}
              </Pressable>
              {canEdit && <Button label="I'll take it" variant="secondary" onPress={() => act(s, "claim")} full />}
            </View>
          ))}
        </>
      )}

      {latest && latestMood && (
        <>
          <SectionHeader title="Latest update" />
          <Pressable
            accessibilityRole="button"
            accessibilityHint="Opens the care log"
            onPress={() => router.push("/care-log")}
            style={({ pressed }) => [styles.update, pressed && { opacity: 0.8 }]}
          >
            <View style={styles.updateTop}>
              <Avatar name={latest.author.name} seed={latest.author.id} size={32} />
              <Text style={[TYPE.bodyStrong, { flex: 1 }]}>{firstName(latest.author.name)}</Text>
              <View style={[styles.moodPill, { backgroundColor: latestMood.bg }]}>
                <Ionicons name={latestMood.icon} size={14} color={latestMood.color} />
                <Text style={[styles.moodText, { color: latestMood.color }]}>{latestMood.label}</Text>
              </View>
            </View>
            <Text style={TYPE.body} numberOfLines={3}>
              {latest.summary}
            </Text>
            <Text style={TYPE.meta}>{ago(latest.createdAt)}</Text>
          </Pressable>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  greetRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm },
  setup: {
    gap: SPACE.sm,
    padding: SPACE.lg,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  setupTop: { flexDirection: "row", alignItems: "flex-start", gap: SPACE.sm },
  progressTrack: { height: 6, borderRadius: 3, backgroundColor: COLORS.primarySoft, overflow: "hidden", marginBottom: SPACE.xs },
  progressFill: { height: 6, borderRadius: 3, backgroundColor: COLORS.primary },
  setupRow: { flexDirection: "row", alignItems: "center", gap: SPACE.md, minHeight: 48, paddingVertical: 4 },
  quickRow: { flexDirection: "row", gap: SPACE.sm },
  homeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
    padding: SPACE.md,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  directions: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: SPACE.sm, minHeight: 36 },
  flagRow: { borderColor: COLORS.attention, backgroundColor: COLORS.attentionBg },
  directionsText: { fontFamily: FONTS.bold, fontSize: 14, color: COLORS.primary },
  quick: {
    flex: 1,
    maxWidth: "32%",
    alignItems: "center",
    gap: 6,
    paddingVertical: SPACE.md,
    paddingHorizontal: 4,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  quickIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  quickText: { fontFamily: FONTS.semibold, fontSize: 13, lineHeight: 17, textAlign: "center", color: COLORS.textPrimary },
  hero: { backgroundColor: COLORS.primary, borderRadius: RADIUS.xl, padding: SPACE.lg + 2, gap: 8 },
  heroLabelRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  heroLabel: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    letterSpacing: 0.5,
    textTransform: "uppercase",
    color: COLORS.onPrimaryMuted,
  },
  heroTitle: { fontFamily: FONTS.bold, fontSize: 20, lineHeight: 26, color: COLORS.onPrimary },
  heroMeta: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 22, color: COLORS.onPrimaryMuted },
  heroActions: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm, marginTop: SPACE.sm },
  calm: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
  pushCard: {
    flexDirection: "row",
    gap: SPACE.md,
    padding: SPACE.lg,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.primarySoft,
  },
  personChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    paddingVertical: 6,
    paddingLeft: 6,
    paddingRight: SPACE.md,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  personText: { fontFamily: FONTS.medium, fontSize: 14, color: COLORS.textPrimary },
  overdueCard: {
    flexDirection: "row",
    gap: SPACE.md,
    padding: SPACE.lg,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  overdueIcon: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.attentionBg,
    alignItems: "center",
    justifyContent: "center",
  },
  openCard: {
    gap: SPACE.md,
    padding: SPACE.lg,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  update: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACE.lg,
    gap: SPACE.sm,
  },
  updateTop: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  moodPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
  },
  moodText: { fontFamily: FONTS.bold, fontSize: 12 },
});
