import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "careconnect_pending_invite_code";

/** Remembers an invite code from a link until the person has signed in. */
export async function savePendingInvite(code: string) {
  await AsyncStorage.setItem(KEY, code);
}

export async function takePendingInvite(): Promise<string | null> {
  const code = await AsyncStorage.getItem(KEY);
  if (code) await AsyncStorage.removeItem(KEY);
  return code;
}

/** Whether a code from a link is waiting, without using it up. */
export async function hasPendingInvite(): Promise<boolean> {
  return !!(await AsyncStorage.getItem(KEY));
}
