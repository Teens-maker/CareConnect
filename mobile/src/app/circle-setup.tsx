import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import { api, setActiveCircleId } from "../lib/api";

export default function CircleSetupScreen() {
  const [circleName, setCircleName] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleCreate() {
    if (!circleName.trim() || !recipientName.trim()) {
      Alert.alert("Missing details", "Enter both a circle name and who you are caring for.");
      return;
    }
    setLoading(true);
    try {
      const circle = await api.createCircle(circleName.trim(), recipientName.trim());
      await setActiveCircleId(circle.id);
      router.replace("/");
    } catch (err: any) {
      Alert.alert("Error", err.message || "Could not create Care Circle");
    } finally {
      setLoading(false);
    }
  }

  async function handleJoin() {
    if (!inviteCode.trim()) {
      Alert.alert("Missing code", "Enter the 6-character family invite code.");
      return;
    }
    setLoading(true);
    try {
      const res = await api.joinCircle(inviteCode.trim());
      await setActiveCircleId(res.circle.id);
      router.replace("/");
    } catch (err: any) {
      Alert.alert("Invalid Code", err.message || "Could not join Care Circle");
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.heading}>Set Up Your Care Circle</Text>
        <Text style={styles.sub}>
          Create a private workspace for your family or join an existing one using an invite code.
        </Text>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>1. Start a New Family Care Circle</Text>
          <TextInput
            style={styles.input}
            placeholder="Circle Name (e.g., Matsemela Family)"
            value={circleName}
            onChangeText={setCircleName}
          />
          <TextInput
            style={styles.input}
            placeholder="Person Receiving Care (e.g., Gogo)"
            value={recipientName}
            onChangeText={setRecipientName}
          />
          <Pressable style={styles.primaryBtn} onPress={handleCreate} disabled={loading}>
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryBtnText}>Create Care Circle</Text>
            )}
          </Pressable>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>2. Join with Family Invite Code</Text>
          <TextInput
            style={styles.input}
            placeholder="6-Character Code (e.g., A4F91C)"
            value={inviteCode}
            onChangeText={setInviteCode}
            autoCapitalize="characters"
            maxLength={6}
          />
          <Pressable style={styles.secondaryBtn} onPress={handleJoin} disabled={loading}>
            <Text style={styles.secondaryBtnText}>Join Existing Circle</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F1F5F9" },
  content: { padding: 20, gap: 16 },
  heading: { color: "#0F172A", fontSize: 24, fontWeight: "700" },
  sub: { color: "#64748B", fontSize: 14, lineHeight: 20 },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    gap: 12,
  },
  cardTitle: { color: "#0F172A", fontSize: 16, fontWeight: "700" },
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
  },
  primaryBtnText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
  secondaryBtn: {
    backgroundColor: "#E0F2FE",
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: "center",
  },
  secondaryBtnText: { color: "#0369A1", fontSize: 15, fontWeight: "700" },
});
