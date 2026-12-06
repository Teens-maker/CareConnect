import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  SafeAreaView,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { api, clearSession, getActiveCircleId, TodayResponse } from "../../lib/api";

export default function CircleTabScreen() {
  const [data, setData] = useState<TodayResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadCircle = useCallback(async () => {
    try {
      const circleId = await getActiveCircleId();
      if (!circleId) return;
      const today = await api.getToday(circleId);
      setData(today);
    } catch (err: any) {
      Alert.alert("Error", err.message || "Could not load Care Circle");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadCircle();
    }, [loadCircle])
  );

  async function handleShareInvite() {
    if (!data) return;
    await Share.share({
      message: `Join our "${data.circle.name}" CareConnect circle to coordinate care for ${data.circle.careRecipientName}.\n\nFamily Invite Code: ${data.circle.inviteCode}`,
    });
  }

  async function handleLogout() {
    await clearSession();
    router.replace("/auth");
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator size="large" color="#0F172A" />
      </SafeAreaView>
    );
  }

  if (!data) return null;

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.inviteCard}>
          <Text style={styles.badge}>PRIVATE FAMILY CIRCLE</Text>
          <Text style={styles.title}>{data.circle.name}</Text>
          <Text style={styles.sub}>Caring for {data.circle.careRecipientName}</Text>

          <View style={styles.codeBox}>
            <View>
              <Text style={styles.codeLabel}>INVITE CODE</Text>
              <Text style={styles.codeValue}>{data.circle.inviteCode}</Text>
            </View>
            <Pressable style={styles.shareBtn} onPress={handleShareInvite}>
              <Text style={styles.shareBtnText}>Share Code</Text>
            </Pressable>
          </View>
        </View>

        <Text style={styles.sectionTitle}>Family Members ({data.circle.members.length})</Text>
        {data.circle.members.map((m) => (
          <View key={m.id} style={styles.memberCard}>
            <View>
              <Text style={styles.memberName}>{m.user.name}</Text>
              <Text style={styles.memberEmail}>{m.user.email}</Text>
            </View>
            <View style={styles.roleBadge}>
              <Text style={styles.roleText}>{m.role}</Text>
            </View>
          </View>
        ))}

        <Pressable style={styles.secondaryBtn} onPress={() => router.push("/circle-setup")}>
          <Text style={styles.secondaryBtnText}>Create or Join Another Care Circle</Text>
        </Pressable>

        <Pressable style={styles.logoutBtn} onPress={handleLogout}>
          <Text style={styles.logoutBtnText}>Sign Out</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "#F1F5F9" },
  container: { flex: 1, backgroundColor: "#F1F5F9" },
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  inviteCard: { backgroundColor: "#0F172A", borderRadius: 16, padding: 20, gap: 6 },
  badge: { color: "#38BDF8", fontSize: 11, fontWeight: "700", letterSpacing: 1 },
  title: { color: "#FFFFFF", fontSize: 22, fontWeight: "700" },
  sub: { color: "#CBD5E1", fontSize: 14 },
  codeBox: {
    marginTop: 10,
    backgroundColor: "#1E293B",
    borderRadius: 12,
    padding: 14,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  codeLabel: { color: "#94A3B8", fontSize: 11, fontWeight: "700" },
  codeValue: { color: "#38BDF8", fontSize: 22, fontWeight: "800", letterSpacing: 2 },
  shareBtn: { backgroundColor: "#38BDF8", borderRadius: 8, paddingHorizontal: 14, paddingVertical: 10 },
  shareBtnText: { color: "#0F172A", fontSize: 13, fontWeight: "800" },
  sectionTitle: { color: "#334155", fontSize: 15, fontWeight: "700", marginTop: 4 },
  memberCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  memberName: { color: "#0F172A", fontSize: 15, fontWeight: "700" },
  memberEmail: { color: "#64748B", fontSize: 12 },
  roleBadge: { backgroundColor: "#E0F2FE", borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 },
  roleText: { color: "#0369A1", fontSize: 11, fontWeight: "700" },
  secondaryBtn: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 6,
  },
  secondaryBtnText: { color: "#0F172A", fontSize: 14, fontWeight: "700" },
  logoutBtn: {
    backgroundColor: "#FEE2E2",
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
  },
  logoutBtnText: { color: "#B91C1C", fontSize: 14, fontWeight: "700" },
});