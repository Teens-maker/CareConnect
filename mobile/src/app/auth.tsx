import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import { api, saveSession, setActiveCircleId } from "../lib/api";

export default function AuthScreen() {
  const [isRegister, setIsRegister] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit() {
    if (!email.trim() || !password.trim() || (isRegister && !name.trim())) {
      Alert.alert("Missing fields", "Please fill in all required fields.");
      return;
    }

    setLoading(true);
    try {
      const res = isRegister
        ? await api.register(name.trim(), email.trim(), password)
        : await api.login(email.trim(), password);

      await saveSession(res.token, res.user);

      const circles = await api.listCircles();
      if (circles.length > 0) {
        await setActiveCircleId(circles[0].id);
        router.replace("/");
      } else {
        router.replace("/circle-setup");
      }
    } catch (err: any) {
      Alert.alert("Authentication Error", err.message || "Could not authenticate");
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.badge}>CARECONNECT</Text>
        <Text style={styles.title}>{isRegister ? "Create Family Account" : "Welcome Back"}</Text>
        <Text style={styles.subtitle}>
          Private intra-family care schedules, shift handoffs, and medication tracking.
        </Text>

        {isRegister && (
          <TextInput
            style={styles.input}
            placeholder="Full Name (e.g., Aaron)"
            value={name}
            onChangeText={setName}
            autoCapitalize="words"
          />
        )}

        <TextInput
          style={styles.input}
          placeholder="Email address"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
        />

        <TextInput
          style={styles.input}
          placeholder="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
        />

        <Pressable style={styles.primaryBtn} onPress={handleSubmit} disabled={loading}>
          {loading ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.primaryBtnText}>{isRegister ? "Create Account" : "Sign In"}</Text>
          )}
        </Pressable>

        <Pressable onPress={() => setIsRegister(!isRegister)} style={styles.switchBtn}>
          <Text style={styles.switchText}>
            {isRegister ? "Already have an account? Sign In" : "New to CareConnect? Create Account"}
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F1F5F9", justifyContent: "center", padding: 20 },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 24,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    gap: 12,
  },
  badge: { color: "#0284C7", fontSize: 12, fontWeight: "800", letterSpacing: 1 },
  title: { color: "#0F172A", fontSize: 24, fontWeight: "700" },
  subtitle: { color: "#64748B", fontSize: 14, lineHeight: 20, marginBottom: 4 },
  input: {
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: "#0F172A",
    backgroundColor: "#F8FAFC",
  },
  primaryBtn: {
    backgroundColor: "#0F172A",
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 4,
  },
  primaryBtnText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
  switchBtn: { alignItems: "center", paddingVertical: 8 },
  switchText: { color: "#0284C7", fontSize: 14, fontWeight: "600" },
});
