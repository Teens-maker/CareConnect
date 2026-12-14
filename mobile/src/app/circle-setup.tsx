import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api, ApiError, setActiveCircleId, SharingBasis } from "../lib/api";
import { SHARING_LABELS } from "../lib/files";
import { COLORS, FONTS, RADIUS, SPACE, TOUCH, TYPE } from "../lib/theme";
import { Banner, Button, Chip } from "../components/ui";

type Mode = "choose" | "create" | "join";

/** Quick starts for the name, in the words South African families use. */
const WHO = ["Gogo", "Mkhulu", "Mama", "Tata", "Ouma", "Oupa"];

export default function CircleSetupScreen() {
  const params = useLocalSearchParams<{ code?: string; mode?: string }>();
  const linkCode = typeof params.code === "string" ? params.code : "";
  const [mode, setMode] = useState<Mode>(linkCode || params.mode === "join" ? "join" : params.mode === "create" ? "create" : "choose");
  const [title, setTitle] = useState<string | null>(null);
  const [givenName, setGivenName] = useState("");
  const [basis, setBasis] = useState<SharingBasis | null>(null);
  const recipientName = [title, givenName.trim()].filter(Boolean).join(" ");
  const [circleName, setCircleName] = useState("");
  const [inviteCode, setInviteCode] = useState(linkCode);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  function go(next: Mode) {
    setProblem(null);
    setMode(next);
  }

  async function create() {
    if (!recipientName.trim()) return setProblem("Who is this circle for?");
    setProblem(null);
    setLoading(true);
    try {
      const name = circleName.trim() || `${givenName.trim().split(" ")[0] || title}'s circle`;
      const circle = await api.createCircle(name, recipientName.trim(), basis);
      await setActiveCircleId(circle.id);
      router.replace("/");
    } catch (err) {
      setProblem(err instanceof ApiError ? err.message : "Couldn't create the circle.");
    } finally {
      setLoading(false);
    }
  }

  async function join() {
    const code = inviteCode.replace(/[\s-]/g, "");
    if (code.length < 6) return setProblem("Enter the code you were sent. It's 8 letters and numbers.");
    setProblem(null);
    setLoading(true);
    try {
      const res = await api.joinCircle(code);
      await setActiveCircleId(res.circle.id);
      router.replace("/");
    } catch (err) {
      setProblem(err instanceof ApiError ? err.message : "Couldn't join with that code.");
    } finally {
      setLoading(false);
    }
  }

  if (mode === "choose") {
    return (
      <ScrollView style={{ backgroundColor: COLORS.canvas }} contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={TYPE.display}>
          How are you joining?
        </Text>
        <Text style={[TYPE.body, { color: COLORS.textSecondary }]}>
          A care circle is a private space for one person and the family helping them.
        </Text>
        <ChoiceCard
          icon="add-circle-outline"
          title="I'm organising care"
          body="Start a circle for someone, then invite family to help."
          onPress={() => go("create")}
        />
        <ChoiceCard
          icon="key-outline"
          title="I have an invite code"
          body="Someone in your family sent you a code on WhatsApp or SMS."
          onPress={() => go("join")}
        />
      </ScrollView>
    );
  }

  return (
    <ScrollView style={{ backgroundColor: COLORS.canvas }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {!linkCode && (
        <Pressable accessibilityRole="button" onPress={() => go("choose")} style={styles.backLink} hitSlop={8}>
          <Ionicons name="arrow-back" size={18} color={COLORS.primary} />
          <Text style={styles.backText}>Other options</Text>
        </Pressable>
      )}

      {mode === "create" ? (
        <>
          <Text accessibilityRole="header" style={TYPE.display}>
            Who are you caring for?
          </Text>
          <View style={styles.card}>
            <View style={styles.wrap}>
              {WHO.map((w) => (
                <Chip
                  key={w}
                  label={w}
                  selected={title === w}
                  onPress={() => setTitle((t) => (t === w ? null : w))}
                />
              ))}
            </View>
            <View style={styles.field}>
              <Text style={TYPE.label}>Their name</Text>
              <TextInput
                accessibilityLabel="Their name"
                style={styles.input}
                value={givenName}
                onChangeText={setGivenName}
                autoCapitalize="words"
                placeholder={title ? "e.g. Nomsa" : "e.g. Gogo Nomsa"}
                placeholderTextColor={COLORS.textMuted}
                maxLength={80}
                onSubmitEditing={create}
              />
            </View>
            <View style={styles.field}>
              <Text style={TYPE.label}>Name the circle (optional)</Text>
              <TextInput
                accessibilityLabel="Circle name"
                style={styles.input}
                value={circleName}
                onChangeText={setCircleName}
                placeholder="e.g. Matsemela family"
                placeholderTextColor={COLORS.textMuted}
                maxLength={80}
              />
            </View>
            <View style={styles.field}>
              <Text style={TYPE.label}>How do you have permission to share their information?</Text>
              <View style={styles.wrap}>
                {(Object.keys(SHARING_LABELS) as SharingBasis[]).map((b) => (
                  <Chip key={b} label={SHARING_LABELS[b]} selected={basis === b} onPress={() => setBasis((cur) => (cur === b ? null : b))} />
                ))}
              </View>
              <Text style={TYPE.meta}>It's recorded with today's date. You can change it later from the Circle tab. The app doesn't decide who has legal authority.</Text>
            </View>
            {!!recipientName && (
              <Text style={TYPE.meta}>
                The circle will be for <Text style={{ fontFamily: FONTS.bold, color: COLORS.textPrimary }}>{recipientName}</Text>.
              </Text>
            )}
            {problem && <Banner tone="attention" text={problem} />}
            <Button label="Create circle" onPress={create} loading={loading} full />
          </View>
          <Text style={TYPE.meta}>You'll be the coordinator. You can invite family and hand that role to someone else later.</Text>
        </>
      ) : (
        <>
          <Text accessibilityRole="header" style={TYPE.display}>
            Enter your invite code
          </Text>
          <View style={styles.card}>
            <TextInput
              accessibilityLabel="Invite code"
              style={[styles.input, styles.code]}
              value={inviteCode}
              onChangeText={setInviteCode}
              autoCapitalize="characters"
              autoCorrect={false}
              autoFocus={!linkCode}
              placeholder="ABCD 2345"
              placeholderTextColor={COLORS.textMuted}
              maxLength={10}
              onSubmitEditing={join}
            />
            <Text style={[TYPE.meta, { textAlign: "center" }]}>8 letters and numbers, from the message your family sent.</Text>
            {problem && <Banner tone="attention" text={problem} />}
            <Button label="Join circle" onPress={join} loading={loading} full />
          </View>
          <Text style={TYPE.meta}>No code? Ask the family coordinator to send one from the Circle tab.</Text>
        </>
      )}
    </ScrollView>
  );
}

function ChoiceCard({
  icon,
  title,
  body,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${body}`}
      onPress={onPress}
      style={({ pressed }) => [styles.choice, pressed && { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft }]}
    >
      <View style={styles.choiceIcon}>
        <Ionicons name={icon} size={26} color={COLORS.primary} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={TYPE.cardTitle}>{title}</Text>
        <Text style={TYPE.meta}>{body}</Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={COLORS.primary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { padding: SPACE.xl, gap: SPACE.md, paddingBottom: 48 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm },
  backLink: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, alignSelf: "flex-start" },
  backText: { fontFamily: FONTS.bold, fontSize: 15, color: COLORS.primary },
  choice: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
    padding: SPACE.lg,
    minHeight: 96,
    borderRadius: RADIUS.lg,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  choiceIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: COLORS.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    gap: SPACE.md,
    padding: SPACE.lg,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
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
  code: { fontFamily: FONTS.bold, fontSize: 24, letterSpacing: 4, textAlign: "center", minHeight: 60 },
});
