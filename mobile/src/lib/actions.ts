import { router } from "expo-router";
import { Alert, Linking, Platform, Share } from "react-native";
import { api, ApiError, CareShift, clearSession, TaskAction, taskActionRequest } from "./api";
import { changeOrQueue } from "./queue";
import { disablePush } from "./notifications";

/** Shows a message. Alert.alert does nothing on web, so the browser preview uses window.alert. */
export function notify(title: string, message: string) {
  if (Platform.OS === "web") window.alert(`${title}\n\n${message}`);
  else Alert.alert(title, message);
}

/** Asks before something that can't be undone. Resolves true if the person confirms. */
export function confirm(title: string, message: string, confirmLabel: string): Promise<boolean> {
  if (Platform.OS === "web") return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      { text: confirmLabel, style: "destructive", onPress: () => resolve(true) },
    ]);
  });
}

export function errorText(err: unknown) {
  return err instanceof ApiError ? err.message : "Something went wrong. Please try again.";
}

type Toast = (message: string, options?: { actionLabel?: string; onAction?: () => void }) => void;

export const SAVED_HERE = "No signal. Saved on this phone, not yet synced. It sends when you're back online.";

const QUEUE_LABEL: Partial<Record<TaskAction, string>> = {
  accept: "Accept",
  decline: "Decline",
  claim: "Take on",
  release: "Hand back",
  ask: "Ask someone to do",
  complete: "Record as done:",
  reopen: "Reopen",
  remind: "Remind about",
  acknowledge: "Mark reminder seen for",
  cancel: "Cancel",
  amend: "Add a correction to",
};

const DONE_MESSAGES: Partial<Record<TaskAction, string>> = {
  accept: "You accepted this. The circle can see it.",
  decline: "Declined. The coordinator will find someone else.",
  claim: "It's yours now.",
  release: "Handed back. It's open for someone else.",
  complete: "Marked done. The circle can see it.",
  reopen: "Reopened.",
  acknowledge: "Marked as seen. Record what happened once it's done.",
  cancel: "Cancelled. The circle can see why.",
  amend: "Correction added. The original stays in the history.",
};

/**
 * Runs a task action, shows a short confirmation (with Undo where it makes sense)
 * and reloads. If someone else changed the task first, says so and shows the latest.
 */
export async function runTaskAction(
  circleId: string,
  shift: CareShift,
  action: TaskAction,
  opts: { toast: Toast; reload: () => void; extra?: Parameters<typeof api.taskAction>[3]; message?: string }
) {
  try {
    const r = taskActionRequest(circleId, shift, action, opts.extra);
    const sent = await changeOrQueue<CareShift>({
      circleId,
      method: "POST",
      path: r.path,
      body: r.body,
      label: `${QUEUE_LABEL[action] ?? "Update"} “${shift.title}”`,
      shiftId: shift.id,
    });
    if (!sent) {
      opts.toast(SAVED_HERE);
      return null;
    }
    const updated = sent.result;
    const undo =
      action === "complete"
        ? () => runTaskAction(circleId, updated, "reopen", { ...opts, extra: undefined, message: "Undone." })
        : action === "claim"
          ? () => runTaskAction(circleId, updated, "release", { ...opts, extra: undefined, message: "Undone." })
          : undefined;
    opts.toast(opts.message ?? DONE_MESSAGES[action] ?? "Saved.", undo ? { actionLabel: "Undo", onAction: undo } : undefined);
    return updated;
  } catch (err) {
    if (err instanceof ApiError && err.isConflict) {
      opts.toast("Someone changed this task while you were looking. You're now seeing the latest.");
    } else {
      notify("Couldn't update the task", errorText(err));
    }
    return null;
  } finally {
    opts.reload();
  }
}

/**
 * The tick box in task lists. Medicine opens the task so the person records
 * "given" or "not given" deliberately; everything else ticks done or undoes.
 */
export function checkTask(circleId: string, shift: CareShift, opts: { toast: Toast; reload: () => void }) {
  if (shift.status === "CANCELLED" || (shift.status === "SCHEDULED" && shift.category === "MEDICATION")) {
    router.push({ pathname: "/task/[id]", params: { id: shift.id } });
    return;
  }
  return runTaskAction(circleId, shift, shift.status === "SCHEDULED" ? "complete" : "reopen", opts);
}

export async function deleteTask(circleId: string, shift: CareShift, after: () => void) {
  const ok = await confirm("Delete this task?", `"${shift.title}" will be removed for everyone in the circle.`, "Delete");
  if (!ok) return false;
  try {
    await api.deleteShift(circleId, shift.id);
    after();
    return true;
  } catch (err) {
    notify("Couldn't delete the task", errorText(err));
    return false;
  }
}

const digits = (phone: string) => phone.replace(/[^\d]/g, "");

/** Opens WhatsApp with a message ready to send. Falls back to the share sheet. */
export async function openWhatsApp(phone: string | null | undefined, text: string) {
  const url = phone
    ? `https://wa.me/${digits(phone)}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;
  try {
    await Linking.openURL(url);
  } catch {
    await Share.share({ message: text }).catch(() => undefined);
  }
}

export async function openSms(phone: string, text: string) {
  const sep = Platform.OS === "ios" ? "&" : "?";
  try {
    await Linking.openURL(`sms:${phone}${sep}body=${encodeURIComponent(text)}`);
  } catch {
    await Share.share({ message: text }).catch(() => undefined);
  }
}

export async function callNumber(phone: string) {
  try {
    await Linking.openURL(`tel:${phone.replace(/\s/g, "")}`);
  } catch {
    notify("Couldn't start the call", `Dial ${phone} on your phone.`);
  }
}

export async function openMaps(place: string) {
  await Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`).catch(() =>
    notify("Couldn't open maps", place)
  );
}

/** Opens turn-by-turn directions to a place in Google Maps (or the browser). */
export async function openDirections(place: string) {
  await Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place)}`).catch(() =>
    notify("Couldn't open maps", place)
  );
}

/** Signs this phone out: stops its notifications, then forgets the session. */
export async function signOut() {
  await disablePush();
  await clearSession();
}
