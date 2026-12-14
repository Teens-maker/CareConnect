import { useEffect, useState } from "react";
import { Linking, Platform, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { api, Preferences, replaceToken, saveUser, WEB } from "../lib/api";
import { confirm, errorText, signOut } from "../lib/actions";
import { enablePush, pushState, PushState } from "../lib/notifications";
import { saveExport } from "../lib/files";
import { COLORS, FONTS, RADIUS, SPACE, TOUCH, TYPE } from "../lib/theme";
import { useToast } from "../components/Toast";
import { Banner, Button, Chip } from "../components/ui";

const QUIET = [
  { label: "Off", start: null, end: null },
  { label: "21:00–06:00", start: "21:00", end: "06:00" },
  { label: "22:00–07:00", start: "22:00", end: "07:00" },
  { label: "23:00–07:00", start: "23:00", end: "07:00" },
] as const;

function Toggle({ label, hint, value, onChange }: { label: string; hint: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={styles.toggle}>
      <View style={{ flex: 1 }}>
        <Text style={TYPE.bodyStrong}>{label}</Text>
        <Text style={TYPE.meta}>{hint}</Text>
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ true: COLORS.primary, false: COLORS.borderStrong }}
        thumbColor={Platform.OS === "android" ? COLORS.surface : undefined}
      />
    </View>
  );
}

function Field(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  secure?: boolean;
  placeholder?: string;
  keyboardType?: "phone-pad" | "default";
  autoComplete?: "current-password" | "new-password" | "name" | "tel";
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={TYPE.label}>{props.label}</Text>
      <TextInput
        accessibilityLabel={props.label}
        style={styles.input}
        value={props.value}
        onChangeText={props.onChange}
        secureTextEntry={props.secure}
        placeholder={props.placeholder}
        placeholderTextColor={COLORS.textMuted}
        keyboardType={props.keyboardType}
        autoComplete={props.autoComplete}
        maxLength={props.secure ? 128 : 80}
      />
    </View>
  );
}

export default function AccountScreen() {
  const toast = useToast();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [showDelete, setShowDelete] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<Preferences | null>(null);
  const [push, setPush] = useState<PushState>("unsupported");

  useEffect(() => {
    api.getPreferences().then(setPrefs).catch(() => undefined);
    pushState().then(setPush);
  }, []);

  async function savePrefs(changes: Partial<Preferences>) {
    if (!prefs) return;
    setPrefs({ ...prefs, ...changes });
    try {
      setPrefs(await api.updatePreferences(changes));
    } catch (err) {
      setProblem(errorText(err));
      api.getPreferences().then(setPrefs).catch(() => undefined);
    }
  }

  async function turnOnPush() {
    const problemText = await enablePush(true);
    if (problemText) setProblem(problemText);
    setPush(await pushState());
  }

  const exportData = () =>
    run("export", async () => {
      await saveExport(await api.exportData());
      toast("Your data is ready.");
    });

  useEffect(() => {
    api
      .me()
      .then((u) => {
        setName(u.name);
        setPhone(u.phone ?? "");
        setEmail(u.email);
      })
      .catch((err) => setProblem(errorText(err)));
  }, []);

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key);
    setProblem(null);
    try {
      await fn();
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  const saveDetails = () =>
    run("details", async () => {
      const user = await api.updateMe({ name: name.trim(), phone: phone.trim() || null });
      await saveUser(user);
      toast("Your details are saved.");
    });

  const changePassword = () =>
    run("password", async () => {
      const { token } = await api.changePassword(current, next);
      await replaceToken(token);
      setCurrent("");
      setNext("");
      toast("Password changed. Your other phones have been signed out.");
    });

  const signOutEverywhere = async () => {
    const ok = await confirm("Sign out of every phone?", "You'll need to sign in again on this phone too.", "Sign out everywhere");
    if (!ok) return;
    await run("everywhere", async () => {
      await api.signOutEverywhere();
      await signOut();
      router.replace("/auth");
    });
  };

  const deleteAccount = async () => {
    const ok = await confirm(
      "Delete your account?",
      "Your account, your updates and your notes are deleted for good. Circles you coordinate alone get a new coordinator. Tasks you have go back to “nobody has this yet”. This can't be undone.",
      "Delete for good"
    );
    if (!ok) return;
    await run("delete", async () => {
      await api.deleteAccount(deletePassword);
      await signOut();
      router.replace("/auth");
    });
  };

  return (
    <ScrollView style={{ backgroundColor: COLORS.canvas }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {problem && <Banner tone="attention" text={problem} />}

      <Text accessibilityRole="header" style={TYPE.section}>
        Your details
      </Text>
      <View style={styles.card}>
        <Field label="Your name" value={name} onChange={setName} autoComplete="name" />
        <Field label="Cellphone number" value={phone} onChange={setPhone} keyboardType="phone-pad" placeholder="e.g. 082 123 4567" autoComplete="tel" />
        <Text style={TYPE.meta}>
          Lets your family send you WhatsApp reminders and call you from the app. Only people in your care circles can see it.
        </Text>
        <Text style={TYPE.meta}>Email: {email}</Text>
        <Button label="Save details" onPress={saveDetails} loading={busy === "details"} />
      </View>

      <Text accessibilityRole="header" style={TYPE.section}>
        Notifications
      </Text>
      <View style={styles.card}>
        {push === "on" ? (
          <Text style={[TYPE.meta, { color: COLORS.doneText }]}>Notifications are on for this phone.</Text>
        ) : push === "unsupported" ? (
          <Text style={TYPE.meta}>This device can't receive notifications. Everything still shows in the app.</Text>
        ) : (
          <>
            <Banner tone="attention" icon="notifications-off-outline" text="Notifications are off on this phone, so you won't be told when someone needs you. Tasks still show in the app." />
            <Button label="Turn on notifications" variant="secondary" onPress={turnOnPush} />
          </>
        )}
        {prefs && (
          <>
            <Toggle label="When I'm asked to help" hint="Someone asks you to do a task" value={prefs.notifyAsked} onChange={(v) => savePrefs({ notifyAsked: v })} />
            <Toggle label="Reminders" hint="Something you have is due" value={prefs.notifyReminders} onChange={(v) => savePrefs({ notifyReminders: v })} />
            <Toggle label="Circle updates" hint="Declines, cancellations, overdue tasks" value={prefs.notifyUpdates} onChange={(v) => savePrefs({ notifyUpdates: v })} />
            <Text style={TYPE.bodyStrong}>Quiet hours</Text>
            <View style={styles.wrap}>
              {QUIET.map((q) => (
                <Chip
                  key={q.label}
                  label={q.label}
                  selected={prefs.quietStart === q.start && prefs.quietEnd === q.end}
                  onPress={() => savePrefs({ quietStart: q.start, quietEnd: q.end })}
                />
              ))}
            </View>
            <Text style={TYPE.meta}>
              During quiet hours notifications wait until the morning. A call for help from your circle always comes through.
            </Text>
          </>
        )}
      </View>

      <Text accessibilityRole="header" style={TYPE.section}>
        Password
      </Text>
      <View style={styles.card}>
        <Field label="Current password" value={current} onChange={setCurrent} secure autoComplete="current-password" />
        <Field label="New password (at least 8 characters)" value={next} onChange={setNext} secure autoComplete="new-password" />
        <Button label="Change password" onPress={changePassword} loading={busy === "password"} disabled={!current || next.length < 8} />
      </View>

      <Text accessibilityRole="header" style={TYPE.section}>
        Security
      </Text>
      <View style={styles.card}>
        <Text style={TYPE.body}>Lost a phone? Sign out of CareConnect on every phone at once.</Text>
        <Button label="Sign out everywhere" variant="secondary" onPress={signOutEverywhere} loading={busy === "everywhere"} />
      </View>

      <Text accessibilityRole="header" style={TYPE.section}>
        Your data
      </Text>
      <View style={styles.card}>
        <Text style={TYPE.body}>Download a copy of what CareConnect holds that you can see: your details, your circles, tasks, updates and contacts.</Text>
        <Button label="Download my data" icon="download-outline" variant="secondary" onPress={exportData} loading={busy === "export"} />
        <Text style={TYPE.body}>Worried about how someone in a circle is treating you or the person being cared for? Contact CareConnect directly. Nobody in your circle is told.</Text>
        <Button label="Get help privately" icon="shield-outline" variant="quiet" onPress={() => Linking.openURL(`${WEB.privacy}#contact`)} />
      </View>

      <Text accessibilityRole="header" style={TYPE.section}>
        Delete account
      </Text>
      <View style={styles.card}>
        <Text style={TYPE.body}>Deletes your account and your data from CareConnect.</Text>
        {showDelete ? (
          <>
            <Field label="Your password, to confirm" value={deletePassword} onChange={setDeletePassword} secure autoComplete="current-password" />
            <Button label="Delete my account" variant="danger" onPress={deleteAccount} loading={busy === "delete"} disabled={!deletePassword} />
          </>
        ) : (
          <Button label="Delete my account…" variant="danger" onPress={() => setShowDelete(true)} />
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  toggle: { flexDirection: "row", alignItems: "center", gap: SPACE.md, minHeight: 48 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm },
  content: { padding: SPACE.xl, gap: SPACE.md, paddingBottom: 48 },
  card: {
    gap: SPACE.md,
    padding: SPACE.lg,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  input: {
    minHeight: TOUCH + 4,
    paddingHorizontal: SPACE.md + 2,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surface,
    fontFamily: FONTS.regular,
    fontSize: 16,
    color: COLORS.textPrimary,
  },
});
