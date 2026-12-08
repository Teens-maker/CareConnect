import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { WEB, api, ApiError, saveSession, setActiveCircleId } from "../lib/api";
import { hasPendingInvite, takePendingInvite } from "../lib/invite";
import { COLORS, FONTS, RADIUS, SPACE, TOUCH, TYPE } from "../lib/theme";
import { Banner, Button } from "../components/ui";

const PROMISES: { icon: keyof typeof Ionicons.glyphMap; text: string }[] = [
  { icon: "people-outline", text: "Everyone in the family sees one shared plan" },
  { icon: "hand-left-outline", text: "Always clear who is doing what, and when" },
  { icon: "lock-closed-outline", text: "Private to the people you invite" },
];

export default function AuthScreen() {
  const [step, setStep] = useState<"welcome" | "form">("welcome");
  const [invited, setInvited] = useState(false);
  const [isRegister, setIsRegister] = useState(false);

  // Opened from an invite link: skip the welcome and go straight to creating an account.
  useEffect(() => {
    hasPendingInvite().then((yes) => {
      if (!yes) return;
      setInvited(true);
      setIsRegister(true);
      setStep("form");
    });
  }, []);

  function start(register: boolean) {
    setIsRegister(register);
    setProblem(null);
    setStep("form");
  }
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function submit() {
    if (!email.trim() || !password || (isRegister && !name.trim())) {
      setProblem("Please fill in every field.");
      return;
    }
    if (isRegister && password.length < 8) {
      setProblem("Use a password of at least 8 characters.");
      return;
    }
    setProblem(null);
    setLoading(true);
    try {
      const res = isRegister
        ? await api.register(name.trim(), email.trim(), password)
        : await api.login(email.trim(), password);
      await saveSession(res.token, res.user);
      const pending = await takePendingInvite();
      if (pending) {
        router.replace({ pathname: "/circle-setup", params: { code: pending } });
        return;
      }
      const circles = await api.listCircles();
      if (circles.length > 0) {
        await setActiveCircleId(circles[0].id);
        router.replace("/");
      } else {
        router.replace("/circle-setup");
      }
    } catch (err) {
      setProblem(err instanceof ApiError ? err.message : "Couldn't sign you in. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  if (step === "welcome") {
    return (
      <SafeAreaView style={styles.safe}>
        <ScrollView contentContainerStyle={styles.welcome}>
          <View style={{ gap: SPACE.lg }}>
            <View style={styles.markLarge} accessible={false}>
              <Ionicons name="heart" size={40} color={COLORS.onPrimary} />
            </View>
            <Text accessibilityRole="header" style={styles.welcomeTitle}>
              Share the care of someone you love
            </Text>
            <Text style={[TYPE.body, { color: COLORS.textSecondary, fontSize: 17, lineHeight: 25 }]}>
              CareConnect keeps visits, medicine, appointments and errands in one place, so nothing falls through the cracks of the family WhatsApp group.
            </Text>
            <View style={{ gap: SPACE.md, marginTop: SPACE.sm }}>
              {PROMISES.map((p) => (
                <View key={p.text} style={styles.promise}>
                  <View style={styles.promiseIcon}>
                    <Ionicons name={p.icon} size={20} color={COLORS.primary} />
                  </View>
                  <Text style={[TYPE.bodyStrong, { flex: 1 }]}>{p.text}</Text>
                </View>
              ))}
            </View>
          </View>
          <View style={{ gap: SPACE.sm }}>
            <Button label="Get started" onPress={() => start(true)} full />
            <Button label="I already have an account" variant="quiet" onPress={() => start(false)} />
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => setStep("welcome")}
            style={styles.back}
            hitSlop={8}
          >
            <Ionicons name="arrow-back" size={24} color={COLORS.textPrimary} />
          </Pressable>
          <Text accessibilityRole="header" style={TYPE.display}>
            {isRegister ? "Create your account" : "Welcome back"}
          </Text>
          <Text style={[TYPE.body, { color: COLORS.textSecondary }]}>
            {isRegister ? "It takes a minute. Next you'll start a circle or join your family's." : "Sign in to see what's happening today."}
          </Text>
          {invited && <Banner tone="info" icon="mail-open-outline" text="You've been invited to a family's circle. Create an account and you'll join it straight after." />}

          <View style={styles.form}>
            {isRegister && (
              <View style={styles.field}>
                <Text style={TYPE.label}>Your name</Text>
                <TextInput
                  style={styles.input}
                  value={name}
                  onChangeText={setName}
                  autoCapitalize="words"
                  autoComplete="name"
                  maxLength={80}
                  placeholder="e.g. Aaron Matsemela"
                  placeholderTextColor={COLORS.textMuted}
                />
              </View>
            )}
            <View style={styles.field}>
              <Text style={TYPE.label}>Email</Text>
              <TextInput
                style={styles.input}
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                maxLength={254}
                placeholder="you@example.com"
                placeholderTextColor={COLORS.textMuted}
              />
            </View>
            <View style={styles.field}>
              <Text style={TYPE.label}>Password</Text>
              <View>
                <TextInput
                  style={[styles.input, { paddingRight: TOUCH + 4 }]}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  autoComplete={isRegister ? "new-password" : "current-password"}
                  maxLength={128}
                  onSubmitEditing={submit}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? "Hide password" : "Show password"}
                  onPress={() => setShowPassword((v) => !v)}
                  style={styles.eye}
                >
                  <Ionicons name={showPassword ? "eye-off-outline" : "eye-outline"} size={22} color={COLORS.textSecondary} />
                </Pressable>
              </View>
              {isRegister ? (
                <Text style={TYPE.meta}>At least 8 characters.</Text>
              ) : (
                <Pressable
                  accessibilityRole="link"
                  onPress={() => router.push({ pathname: "/reset-password", params: { email: email.trim() } })}
                  style={{ minHeight: 40, justifyContent: "center", alignSelf: "flex-start" }}
                >
                  <Text style={[TYPE.meta, { color: COLORS.primary, fontFamily: FONTS.bold }]}>Forgot your password?</Text>
                </Pressable>
              )}
            </View>

            {problem && <Banner tone="attention" text={problem} />}

            <Button label={isRegister ? "Create account" : "Sign in"} onPress={submit} loading={loading} full />
            {isRegister && (
              <Text style={[TYPE.meta, { textAlign: "center" }]}>
                By creating an account you agree to our{" "}
                <Text accessibilityRole="link" style={{ color: COLORS.primary, fontFamily: FONTS.bold }} onPress={() => Linking.openURL(WEB.privacy)}>
                  privacy policy
                </Text>
                .
              </Text>
            )}
            <Button
              label={isRegister ? "I already have an account" : "New here? Create an account"}
              variant="quiet"
              onPress={() => {
                setIsRegister(!isRegister);
                setProblem(null);
              }}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.canvas },
  content: { padding: SPACE.xxl, paddingTop: SPACE.lg, gap: SPACE.sm, flexGrow: 1 },
  back: { width: 44, height: 44, marginLeft: -10, alignItems: "center", justifyContent: "center", marginBottom: SPACE.sm },
  welcome: { flexGrow: 1, justifyContent: "space-between", padding: SPACE.xxl, paddingTop: SPACE.section * 2, gap: SPACE.section },
  markLarge: {
    width: 72,
    height: 72,
    borderRadius: 24,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  welcomeTitle: { fontFamily: FONTS.extrabold, fontSize: 32, lineHeight: 38, letterSpacing: -0.6, color: COLORS.textPrimary },
  promise: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
  promiseIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  mark: {
    width: 56,
    height: 56,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: SPACE.lg,
  },
  form: { gap: SPACE.md, marginTop: SPACE.xl },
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
  eye: { position: "absolute", right: 2, top: 2, width: TOUCH, height: TOUCH, alignItems: "center", justifyContent: "center" },
});
