import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import Constants from "expo-constants";
import { confirm, signOut as signOutPhone } from "../../lib/actions";
import { useCircle } from "../../lib/useCircle";
import { WEB } from "../../lib/api";
import { GREETING_LANGUAGES, useGreetingLanguage } from "../../lib/settings";
import { firstName } from "../../lib/tasks";
import { COLORS, RADIUS, SPACE, TOUCH, TYPE } from "../../lib/theme";
import { Avatar, Chip, LoadingScreen, Screen, SectionHeader } from "../../components/ui";

type IconName = keyof typeof Ionicons.glyphMap;

function Row({
  icon,
  label,
  hint,
  onPress,
  danger,
  last,
}: {
  icon: IconName;
  label: string;
  hint?: string;
  onPress: () => void;
  danger?: boolean;
  last?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress}
      style={({ pressed }) => [styles.row, !last && styles.divider, pressed && { backgroundColor: COLORS.surfaceMuted }]}
    >
      <View style={[styles.iconWrap, danger && { backgroundColor: COLORS.dangerBg }]}>
        <Ionicons name={icon} size={20} color={danger ? COLORS.danger : COLORS.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[TYPE.bodyStrong, danger && { color: COLORS.danger }]}>{label}</Text>
        {!!hint && <Text style={TYPE.meta}>{hint}</Text>}
      </View>
      {!danger && <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />}
    </Pressable>
  );
}

export default function MoreScreen() {
  const { user, data, loading } = useCircle();
  const [language, setLanguage] = useGreetingLanguage();
  if (loading) return <LoadingScreen />;
  const recipient = firstName(data?.circle.careRecipientName);

  async function signOut() {
    const ok = await confirm("Sign out?", "You'll need your email and password to sign back in.", "Sign out");
    if (!ok) return;
    await signOutPhone();
    router.replace("/auth");
  }

  return (
    <Screen>
      <View style={styles.profile}>
        <Avatar name={user?.name} seed={user?.id} size={52} />
        <View style={{ flex: 1 }}>
          <Text style={TYPE.title}>{user?.name ?? "Your account"}</Text>
          <Text style={TYPE.meta}>{user?.email}</Text>
        </View>
      </View>

      <SectionHeader title="Care" />
      <View style={styles.group}>
        <Row
          icon="phone-portrait-outline"
          label={`${recipient}'s view`}
          hint="Large, simple screen for their own phone"
          onPress={() => router.push("/for-me")}
        />
        <Row icon="chatbubbles-outline" label="Care log" hint="Updates and how the day went" onPress={() => router.push("/care-log")} />
        <Row icon="cart-outline" label="Shopping list" hint="What to buy, and who's buying it" onPress={() => router.push("/shopping")} />
        <Row icon="folder-outline" label="Documents" hint="Clinic letters, ID copies, medical aid cards" onPress={() => router.push("/documents")} />
        <Row icon="pulse-outline" label="Activity" hint="Everything that changed, newest first" onPress={() => router.push("/activity")} />
        <Row
          icon="swap-horizontal-outline"
          label="Switch care circle"
          hint="If you help more than one person"
          onPress={() => router.push("/switch-circle")}
        />
        <Row
          icon="add-circle-outline"
          label="Start or join a circle"
          onPress={() => router.push("/circle-setup")}
          last
        />
      </View>

      <SectionHeader title="Greeting" />
      <View style={styles.chips} accessibilityRole="radiogroup">
        {GREETING_LANGUAGES.map((l) => (
          <Chip key={l} label={l} selected={language === l} onPress={() => setLanguage(l)} />
        ))}
      </View>

      <SectionHeader title="Account" />
      <View style={styles.group}>
        <Row
          icon="person-circle-outline"
          label="Your account"
          hint={user?.phone ? "Details, password, sign out everywhere, delete" : "Add your cellphone for WhatsApp reminders"}
          onPress={() => router.push("/account")}
        />
        <Row icon="shield-checkmark-outline" label="Privacy policy" hint="What we keep and who can see it" onPress={() => Linking.openURL(WEB.privacy)} />
        <Row icon="log-out-outline" label="Sign out" onPress={signOut} danger last />
      </View>

      <Text style={[TYPE.meta, { textAlign: "center", marginTop: SPACE.lg }]}>
        CareConnect {Constants.expoConfig?.version ?? ""}
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  profile: { flexDirection: "row", alignItems: "center", gap: SPACE.md, marginTop: SPACE.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm },
  group: { borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: SPACE.md, minHeight: TOUCH + 16, paddingHorizontal: SPACE.lg },
  divider: { borderBottomWidth: 1, borderBottomColor: COLORS.divider },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
});
