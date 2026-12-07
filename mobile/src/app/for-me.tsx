import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { api, CareShift } from "../lib/api";
import { callNumber, errorText, notify, runTaskAction } from "../lib/actions";
import { useCircle } from "../lib/useCircle";
import { firstName, isOpen } from "../lib/tasks";
import { COLORS, FONTS, formatTime, isSameDay, RADIUS, SPACE, TOUCH } from "../lib/theme";
import { useToast } from "../components/Toast";
import { Avatar, LoadingScreen } from "../components/ui";

/**
 * "Today for me": a calm, large-print view for the person being cared for,
 * for example on their own phone. Big buttons, two languages, nothing to configure.
 * isiXhosa wording should be checked by a first-language speaker before release.
 */
const COPY = {
  en: {
    hello: (n: string) => `Hello, ${n}`,
    today: (d: Date) => `Today is ${d.toLocaleDateString("en-ZA", { weekday: "long" })}`,
    nothing: "Nothing planned for today.",
    took: "I've taken it",
    tookDone: "You said you took it",
    undo: "Undo",
    call: "Call family",
    help: "I need help",
    helpSent: "We told your family that you asked for help.",
    emergency: "In an emergency, call an ambulance: 10177.",
    back: "Back",
  },
  xh: {
    hello: (n: string) => `Molo, ${n}`,
    today: (d: Date) =>
      `Namhlanje ${["yiCawa", "nguMvulo", "nguLwesibini", "nguLwesithathu", "nguLwesine", "nguLwesihlanu", "nguMgqibelo"][d.getDay()]}`,
    nothing: "Akukho nto icwangcisiweyo namhlanje.",
    took: "Ndiwathathile",
    tookDone: "Uthe uwathathile",
    undo: "Buyisa",
    call: "Tsalela usapho",
    help: "Ndidinga uncedo",
    helpSent: "Sixelele usapho lwakho ukuba ufuna uncedo.",
    emergency: "Kwimeko kaxakeka, tsalela i-ambulensi: 10177.",
    back: "Buya",
  },
};

export default function ForMeScreen() {
  const { data, loading, reload } = useCircle();
  const toast = useToast();
  const [lang, setLang] = useState<"en" | "xh">("xh");
  const [helpSent, setHelpSent] = useState(false);
  const t = COPY[lang];

  if (loading || !data) return <LoadingScreen />;

  const now = new Date();
  const items = data.circle.shifts
    .filter((s) => isSameDay(new Date(s.scheduledAt), now))
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const family = data.circle.members.filter((m) => !!m.user.phone).slice(0, 4);

  async function took(s: CareShift) {
    await runTaskAction(data!.circle.id, s, isOpen(s) ? "complete" : "reopen", {
      toast,
      reload,
      extra: isOpen(s) ? { via: "from their own view" } : undefined,
      message: isOpen(s) ? t.tookDone : t.undo,
    });
  }

  async function askForHelp() {
    try {
      await api.askForHelp(data!.circle.id);
      setHelpSent(true);
    } catch (err) {
      notify("Couldn't send", errorText(err));
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel={t.back} onPress={() => router.back()} style={styles.back}>
          <Ionicons name="chevron-back" size={24} color={COLORS.textPrimary} />
        </Pressable>
        <View style={styles.toggle} accessibilityRole="radiogroup" accessibilityLabel="Language">
          {(["en", "xh"] as const).map((l) => (
            <Pressable
              key={l}
              accessibilityRole="radio"
              accessibilityState={{ selected: lang === l }}
              onPress={() => setLang(l)}
              style={[styles.toggleBtn, lang === l && { backgroundColor: COLORS.primary }]}
            >
              <Text style={[styles.toggleText, lang === l && { color: COLORS.onPrimary }]}>{l === "en" ? "English" : "isiXhosa"}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={styles.hello}>
          {t.hello(firstName(data.circle.careRecipientName))}
        </Text>
        <Text style={styles.today}>{t.today(now)}</Text>

        {items.length === 0 && <Text style={styles.body}>{t.nothing}</Text>}
        {items.map((s) => {
          const done = !isOpen(s);
          const isMedicine = s.category === "MEDICATION";
          return (
            <View key={s.id} style={[styles.item, isMedicine ? styles.itemPlain : styles.itemLavender]}>
              <Text style={styles.time}>{formatTime(s.scheduledAt)}</Text>
              <Text style={styles.itemTitle}>{s.title}</Text>
              {!isMedicine && s.assignee && (
                <View style={styles.helper}>
                  <Avatar name={s.assignee.name} seed={s.assignee.id} size={32} />
                  <Text style={styles.body}>{firstName(s.assignee.name)}</Text>
                </View>
              )}
              {isMedicine &&
                (done ? (
                  <View role="status" style={styles.doneRow}>
                    <Ionicons name="checkmark" size={26} color={COLORS.done} />
                    <Text style={[styles.body, { flex: 1, color: "#0B4A45", fontFamily: FONTS.bold }]}>{t.tookDone}</Text>
                    <Pressable accessibilityRole="button" onPress={() => took(s)} style={styles.undo}>
                      <Text style={styles.undoText}>{t.undo}</Text>
                    </Pressable>
                  </View>
                ) : (
                  <Pressable accessibilityRole="button" onPress={() => took(s)} style={styles.bigBtn}>
                    <Text style={styles.bigBtnText}>{t.took}</Text>
                  </Pressable>
                ))}
            </View>
          );
        })}

        {family.length > 0 && (
          <>
            <Text style={styles.section}>{t.call}</Text>
            <View style={styles.grid}>
              {family.map((m) => (
                <Pressable
                  key={m.user.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${t.call}: ${firstName(m.user.name)}`}
                  onPress={() => callNumber(m.user.phone!)}
                  style={styles.callCard}
                >
                  <Avatar name={m.user.name} seed={m.user.id} size={60} />
                  <Text style={styles.callName}>{firstName(m.user.name)}</Text>
                </Pressable>
              ))}
            </View>
          </>
        )}

        {helpSent ? (
          <View role="status" style={styles.helpSent}>
            <Text style={styles.body}>{t.helpSent}</Text>
          </View>
        ) : (
          <Pressable accessibilityRole="button" onPress={askForHelp} style={styles.helpBtn}>
            <Text style={styles.helpText}>{t.help}</Text>
          </Pressable>
        )}
        <Pressable accessibilityRole="button" onPress={() => callNumber("10177")}>
          <Text style={[styles.body, { color: "#4A3F5C" }]}>{t.emergency}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: SPACE.xl, paddingTop: SPACE.md },
  back: { width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, backgroundColor: COLORS.canvas, alignItems: "center", justifyContent: "center" },
  toggle: { flexDirection: "row", padding: 4, borderRadius: RADIUS.pill, backgroundColor: COLORS.primarySoft },
  toggleBtn: { minHeight: 44, paddingHorizontal: SPACE.lg, borderRadius: RADIUS.pill, justifyContent: "center" },
  toggleText: { fontFamily: FONTS.bold, fontSize: 16, color: COLORS.primary },
  content: { padding: SPACE.xl, gap: SPACE.lg, paddingBottom: 48 },
  hello: { fontFamily: FONTS.extrabold, fontSize: 34, lineHeight: 40, color: COLORS.textPrimary },
  today: { fontFamily: FONTS.medium, fontSize: 20, lineHeight: 28, color: "#4A3F5C", marginTop: -SPACE.sm },
  body: { fontFamily: FONTS.medium, fontSize: 18, lineHeight: 26, color: "#2E2638" },
  item: { padding: SPACE.lg + 2, borderRadius: RADIUS.xl, gap: 6 },
  itemLavender: { backgroundColor: COLORS.primarySoft },
  itemPlain: { backgroundColor: COLORS.canvas, borderWidth: 1, borderColor: COLORS.border },
  time: { fontFamily: FONTS.bold, fontSize: 18, color: COLORS.primary },
  itemTitle: { fontFamily: FONTS.extrabold, fontSize: 22, lineHeight: 29, color: COLORS.textPrimary },
  helper: { flexDirection: "row", alignItems: "center", gap: SPACE.sm, marginTop: 4 },
  bigBtn: { marginTop: SPACE.sm, minHeight: 64, borderRadius: RADIUS.lg, backgroundColor: COLORS.primary, alignItems: "center", justifyContent: "center" },
  bigBtnText: { fontFamily: FONTS.extrabold, fontSize: 20, color: COLORS.onPrimary },
  doneRow: {
    marginTop: SPACE.sm,
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.doneBg,
  },
  undo: { minHeight: TOUCH, justifyContent: "center", paddingHorizontal: 6 },
  undoText: { fontFamily: FONTS.bold, fontSize: 17, color: "#0B4A45", textDecorationLine: "underline" },
  section: { fontFamily: FONTS.extrabold, fontSize: 20, color: COLORS.textPrimary, marginTop: SPACE.sm },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.md },
  callCard: {
    flexBasis: "47%",
    flexGrow: 1,
    alignItems: "center",
    gap: SPACE.sm,
    paddingVertical: SPACE.lg,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  callName: { fontFamily: FONTS.bold, fontSize: 18, color: COLORS.textPrimary },
  helpBtn: {
    minHeight: 64,
    borderRadius: RADIUS.lg,
    borderWidth: 2,
    borderColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    marginTop: SPACE.sm,
  },
  helpText: { fontFamily: FONTS.extrabold, fontSize: 20, color: COLORS.primary },
  helpSent: { padding: SPACE.lg, borderRadius: RADIUS.lg, backgroundColor: COLORS.primarySoft },
});
