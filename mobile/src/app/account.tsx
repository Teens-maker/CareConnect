import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { api, replaceToken, saveUser } from "../lib/api";
import { confirm, errorText, signOut } from "../lib/actions";
import { COLORS, FONTS, RADIUS, SPACE, TOUCH, TYPE } from "../lib/theme";
import { useToast } from "../components/Toast";
import { Banner, Button } from "../components/ui";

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
