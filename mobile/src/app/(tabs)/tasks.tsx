import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { router } from "expo-router";
import type { CareShift } from "../../lib/api";
import { runTaskAction, checkTask } from "../../lib/actions";
import { useCircle } from "../../lib/useCircle";
import { canComplete, collapseRepeats, isMine, isOpen, isOverdue, askedMe } from "../../lib/tasks";
import { SPACE, TYPE } from "../../lib/theme";
import { AddTaskButton, CircleHeader } from "../../components/CircleHeader";
import { listCard, TaskRow } from "../../components/TaskRow";
import { useToast } from "../../components/Toast";
import { Banner, Button, Chip, EmptyState, IconButton, LoadingScreen, Screen, SectionHeader } from "../../components/ui";

type Filter = "OPEN" | "MINE" | "UNRESOLVED" | "DONE";

export default function TasksScreen() {
  const { data, user, loading, refreshing, refresh, reload, error, canEdit, role } = useCircle();
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>("OPEN");

  if (loading) return <LoadingScreen />;
  if (!data) {
    return (
      <Screen onRefresh={refresh} refreshing={refreshing}>
        <Banner tone="attention" text={error?.message ?? "Couldn't load tasks."} />
        <Button label="Try again" onPress={reload} />
      </Screen>
    );
  }

  const meId = user?.id;
  const onCheck = (s: CareShift) => checkTask(data.circle.id, s, { toast, reload });
  const all = [...data.circle.shifts].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const open = all.filter(isOpen);
  const done = all.filter((s) => !isOpen(s)).reverse();
  const mine = open.filter((s) => isMine(s, meId) || askedMe(s, meId));
  const unresolved = open.filter((s) => s.ownership !== "ACCEPTED");

  const list = collapseRepeats(filter === "DONE" ? done : filter === "MINE" ? mine : filter === "UNRESOLVED" ? unresolved : open);
  const overdue = filter === "DONE" ? [] : list.filter((s) => isOverdue(s));
  const rest = filter === "DONE" ? list : list.filter((s) => !isOverdue(s));

  const renderList = (items: CareShift[]) => (
    <View style={listCard.card}>
      {items.map((s, i) => (
        <TaskRow
          key={s.id}
          shift={s}
          meId={meId}
          checkable={canComplete(s, meId, role)}
          onCheck={onCheck}
          showDay
          last={i === items.length - 1}
        />
      ))}
    </View>
  );

  return (
    <Screen refreshing={refreshing} onRefresh={refresh} footer={canEdit ? <AddTaskButton /> : null}>
      <CircleHeader recipientName={data.circle.careRecipientName} circleId={data.circle.id} />
      {error && <Banner tone="attention" text={`${error.message} This may be out of date.`} />}

      <Text accessibilityRole="header" style={[TYPE.display, { marginTop: SPACE.xs }]}>
        Tasks
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: SPACE.sm }}>
        <Chip label={`Open ${open.length}`} selected={filter === "OPEN"} onPress={() => setFilter("OPEN")} />
        <Chip label={`Mine ${mine.length}`} selected={filter === "MINE"} onPress={() => setFilter("MINE")} />
        <Chip label={`Not accepted ${unresolved.length}`} selected={filter === "UNRESOLVED"} onPress={() => setFilter("UNRESOLVED")} />
        <Chip label={`Done ${done.length}`} selected={filter === "DONE"} onPress={() => setFilter("DONE")} />
      </ScrollView>

      {list.length === 0 ? (
        <EmptyState
          icon="checkbox-outline"
          title={filter === "DONE" ? "Nothing done yet" : filter === "UNRESOLVED" ? "Everything has someone" : "No open tasks"}
          body={
            filter === "DONE"
              ? "Finished tasks show here."
              : filter === "UNRESOLVED"
                ? "Every open task has been accepted by someone."
                : canEdit
                  ? "Tap + to add medicine, a visit, an appointment or an errand."
                  : "When someone adds a task, it will show here."
          }
        />
      ) : (
        <>
          {overdue.length > 0 && (
            <>
              <SectionHeader title="Overdue" count={overdue.length} />
              {renderList(overdue)}
            </>
          )}
          {rest.length > 0 && (
            <>
              {overdue.length > 0 && <SectionHeader title="Coming up" count={rest.length} />}
              {renderList(rest)}
            </>
          )}
        </>
      )}
      {!canEdit && <Text style={TYPE.meta}>You can see tasks but not change them.</Text>}
    </Screen>
  );
}
