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
import { Ionicons } from "@expo/vector-icons";
import { api, clearSession, getActiveCircleId, TodayResponse } from "../../lib/api";
import { COLORS, getInitials } from "../../lib/theme";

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
        <ActivityIndicator size="large" color={COLORS.primary} />
      </SafeAreaView>
    );
  }

  if (!data) return null;

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        {/* Digital Family Pass Card */}
        <View style={styles.inviteCard}>
          <View style={styles.passHeader}>
            <Text style={styles.badge}>PRIVATE CARE CIRCLE</Text>
            <Ionicons name="shield-checkmark" size={18} color="#5EEAD4" />
          </View>
          <Text style={styles.title}>{data.circle.name}</Text>
          <Text style={styles.sub}>Caring for {data.circle.careRecipientName}</Text>

          <View style={styles.codeBox}>
            <View>
              <Text style={styles.codeLabel}>FAMILY INVITE CODE</Text>
              <Text style={styles.codeValue}>{data.circle.inviteCode}</Text>
            </View>
            <Pressable style={styles.shareBtn} onPress={handleShareInvite}>
              <Ionicons name="share-social" size={16} color={COLORS.primary} />
              <Text style={styles.shareBtnText}>Invite</Text>
            </Pressable>
          </View>
        </View>

        {/* Family Roster */}
        <Text style={styles.sectionTitle}>Family Roster ({data.circle.members.length})</Text>
        {data.circle.members.map((m) => (
          <View key={m.id} style={styles.memberCard}>
            <View style={styles.memberLeft}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{getInitials(m.user.name)}</Text>
              </View>
              <View>
                <Text style={styles.memberName}>{m.user.name}</Text>
                <Text style={styles.memberEmail}>{m.user.email}</Text>
              </View>
            </View>
            <View style={styles.roleBadge}>
              <Text style={styles.roleText}>{m.role}</Text>
            </View>
          </View>
        ))}

        {/* Circle Management Actions */}
        <Pressable style={styles.secondaryBtn} onPress={() => router.push("/circle-setup")}>
          <Ionicons name="add-circle-outline" size={18} color={COLORS.textPrimary} />
          <Text style={styles.secondaryBtnText}>Create or Join Another Circle</Text>
        </Pressable>

        <Pressable style={styles.logoutBtn} onPress={handleLogout}>
          <Ionicons name="log-out-outline" size={18} color={COLORS.danger} />
          <Text style={styles.logoutBtnText}>Sign Out</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: COLORS.canvas },
  container: { flex: 1, backgroundColor: COLORS.canvas },
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  inviteCard: {
    backgroundColor: COLORS.primary,
    borderRadius: 20,
    padding: 20,
    gap: 6,
    shadowColor: COLORS.primary,
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  passHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  badge: { color: "#5EEAD4", fontSize: 11, fontWeight: "800", letterSpacing: 1 },
  title: { color: "#FFFFFF", fontSize: 23, fontWeight: "800" },
  sub: { color: "#CBD5E1", fontSize: 14 },
  codeBox: {
    marginTop: 12,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderRadius: 14,
    padding: 14,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  codeLabel: { color: "#94A3B8", fontSize: 10, fontWeight: "700", letterSpacing: 0.8 },
  codeValue: { color: "#5EEAD4", fontSize: 24, fontWeight: "800", letterSpacing: 3, marginTop: 2 },
  shareBtn: {
    backgroundColor: "#5EEAD4",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  shareBtnText: { color: COLORS.primary, fontSize: 13, fontWeight: "800" },
  sectionTitle: { color: COLORS.textPrimary, fontSize: 15, fontWeight: "800", marginTop: 6 },
  memberCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  memberLeft: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.primarySoft,
    justifyContent: "center",
    alignItems: "center",
  },
  avatarText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  memberName: { color: COLORS.textPrimary, fontSize: 15, fontWeight: "700" },
  memberEmail: { color: COLORS.textSecondary, fontSize: 12 },
  roleBadge: {
    backgroundColor: COLORS.accentLight,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  roleText: { color: COLORS.accentText, fontSize: 11, fontWeight: "800" },
  secondaryBtn: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: 14,
    paddingVertical: 14,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
    marginTop: 6,
  },
  secondaryBtnText: { color: COLORS.textPrimary, fontSize: 14, fontWeight: "700" },
  logoutBtn: {
    backgroundColor: COLORS.dangerBg,
    borderRadius: 14,
    paddingVertical: 14,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
  },
  logoutBtnText: { color: COLORS.danger, fontSize: 14, fontWeight: "700" },
});