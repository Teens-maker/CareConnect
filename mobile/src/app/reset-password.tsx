import { useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { api, ApiError, saveSession, setActiveCircleId } from "../lib/api";
import { COLORS, FONTS, RADIUS, SPACE, TOUCH, TYPE } from "../lib/theme";
import { useToast } from "../components/Toast";
import { Banner, Button } from "../components/ui";

/** Forgot password: email a 6-digit code, then set a new password with it. */
export default function ResetPasswordScreen() {
  const params = useLocalSearchParams<{ email?: string }>();
  const toast = useToast();
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState(typeof params.email === "string" ? params.email : "");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function sendCode() {
    if (!email.trim()) return setProblem("Enter the email you signed up with.");
    setBusy(true);
    setProblem(null);
    try {
      const r = await api.forgotPassword(email.trim());
      setInfo(`${r.message} It expires in 15 minutes. Check your spam folder too.`);
      setStep("code");
    } catch (err) {
      setProblem(err instanceof ApiError ? err.message : "Couldn't send the code.");
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    if (code.replace(/\s/g, "").length !== 6) return setProblem("Enter the 6-digit code from the email.");
    if (password.length < 8) return setProblem("Use a new password of at least 8 characters.");
    setBusy(true);
    setProblem(null);
    try {
      const r = await api.resetPassword(email.trim(), code, password);
      await saveSession(r.token, r.user);
      const circles = await api.listCircles();
      if (circles.length) await setActiveCircleId(circles[0].id);
      toast("Password changed. Other phones have been signed out.");
      router.replace(circles.length ? "/" : "/circle-setup");
    } catch (err) {
      setProblem(err instanceof ApiError ? err.message : "Couldn't reset the password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={{ backgroundColor: COLORS.canvas }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={TYPE.display}>
        {step === "email" ? "Forgot your password?" : "Check your email"}
      </Text>
      <Text style={[TYPE.body, { color: COLORS.textSecondary }]}>
        {step === "email"
          ? "We'll email you a 6-digit code to set a new one."
          : `Enter the code we sent to ${email.trim()}, and choose a new password.`}
      </Text>

      {step === "email" ? (
        <View style={styles.field}>
          <Text style={TYPE.label}>Email</Text>
          <TextInput
            accessibilityLabel="Email"
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            placeholder="you@example.com"
            placeholderTextColor={COLORS.textMuted}
            maxLength={254}
          />
        </View>
      ) : (
        <>
          {info && <Banner text={info} />}
          <View style={styles.field}>
            <Text style={TYPE.label}>Code</Text>
            <TextInput
              accessibilityLabel="6-digit code"
              style={[styles.input, styles.code]}
              value={code}
              onChangeText={setCode}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              maxLength={7}
              placeholder="123456"
              placeholderTextColor={COLORS.textMuted}
            />
          </View>
          <View style={styles.field}>
            <Text style={TYPE.label}>New password</Text>
            <TextInput
              accessibilityLabel="New password"
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="new-password"
              maxLength={128}
            />
            <Text style={TYPE.meta}>At least 8 characters.</Text>
          </View>
        </>
      )}

      {problem && <Banner tone="attention" text={problem} />}
      {step === "email" ? (
        <Button label="Email me a code" onPress={sendCode} loading={busy} full />
      ) : (
        <>
          <Button label="Set new password" onPress={reset} loading={busy} full />
          <Button label="Send a new code" variant="quiet" onPress={sendCode} />
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: SPACE.xl, gap: SPACE.md, paddingBottom: 48 },
  field: { gap: 6 },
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
  code: { fontFamily: FONTS.bold, fontSize: 22, letterSpacing: 6, textAlign: "center" },
});
