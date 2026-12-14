import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import {
  api,
  CareDocument,
  CircleMemberInfo,
  CircleRole,
  DocumentCategory,
  DocumentVisibility,
  getActiveCircleId,
  getSession,
} from "../lib/api";
import { confirm, errorText, notify } from "../lib/actions";
import { fileSize, openDocument, PickedFile, pickFile, uploadDocument } from "../lib/files";
import { ago, firstName } from "../lib/tasks";
import { COLORS, FONTS, RADIUS, SPACE, TOUCH, TYPE } from "../lib/theme";
import { useToast } from "../components/Toast";
import { Banner, Button, Chip, IconButton, Pill } from "../components/ui";

const CATEGORY: Record<DocumentCategory, { label: string; icon: React.ComponentProps<typeof Ionicons>["name"] }> = {
  MEDICAL: { label: "Medical", icon: "medkit-outline" },
  ID: { label: "ID and cards", icon: "card-outline" },
  LEGAL: { label: "Legal", icon: "document-text-outline" },
  INSURANCE: { label: "Medical aid and insurance", icon: "shield-checkmark-outline" },
  OTHER: { label: "Other", icon: "folder-outline" },
};

const VISIBILITY: Record<DocumentVisibility, { label: string; icon: React.ComponentProps<typeof Ionicons>["name"] }> = {
  ALL: { label: "Everyone in the circle", icon: "people-outline" },
  COORDINATORS: { label: "Coordinators only", icon: "star-outline" },
  SELECTED: { label: "Only people I choose", icon: "lock-closed-outline" },
};

/**
 * The circle's documents: clinic letters, ID copies, medical aid cards. Who can see each
 * one is chosen before upload; files are stored encrypted and only opened through the app.
 */
export default function DocumentsScreen() {
  const toast = useToast();
  const [circleId, setCircleId] = useState<string | null>(null);
  const [docs, setDocs] = useState<CareDocument[] | null>(null);
  const [members, setMembers] = useState<CircleMemberInfo[]>([]);
  const [role, setRole] = useState<CircleRole | undefined>();
  const [meId, setMeId] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // New upload
  const [file, setFile] = useState<PickedFile | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<DocumentCategory>("MEDICAL");
  const [visibility, setVisibility] = useState<DocumentVisibility>("ALL");
  const [allowed, setAllowed] = useState<string[]>([]);
  const [uploading, setUploading] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [cid, session] = await Promise.all([getActiveCircleId(), getSession()]);
      if (!cid) return;
      setCircleId(cid);
      setMeId(session.user?.id);
      const [list, today] = await Promise.all([api.listDocuments(cid), api.getToday(cid)]);
      setDocs(list);
      setMembers(today.circle.members);
      setRole(today.currentUserRole);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const canEdit = !!role && role !== "VIEWER";

  async function choose() {
    const picked = await pickFile();
    if (!picked) return;
    if (picked.size && picked.size > 10 * 1024 * 1024) return notify("That file is too big", "Files can be up to 10 MB.");
    setFile(picked);
    setTitle((t) => t || picked.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "));
  }

  async function upload() {
    if (!file || !circleId) return;
    if (!title.trim()) return notify("Add a name", "Say what this document is, like “Clinic referral letter”.");
    if (visibility === "SELECTED" && allowed.length === 0) return notify("Choose who can see it", "Pick at least one person.");
    setUploading("new");
    try {
      await uploadDocument(circleId, file, { title: title.trim(), category, visibility, allowed });
      toast("Uploaded. Only the people you chose can open it.");
      setFile(null);
      setTitle("");
      setAllowed([]);
      setVisibility("ALL");
      load();
    } catch (err) {
      notify("Couldn't upload it", errorText(err));
    } finally {
      setUploading(null);
    }
  }

  async function replace(doc: CareDocument) {
    const picked = await pickFile();
    if (!picked) return;
    setUploading(doc.id);
    try {
      await uploadDocument(circleId!, picked, { documentId: doc.id });
      toast("New version saved. The old one is kept in its history.");
      load();
    } catch (err) {
      notify("Couldn't upload it", errorText(err));
    } finally {
      setUploading(null);
    }
  }

  async function remove(doc: CareDocument) {
    if (!(await confirm("Delete this document?", `“${doc.title}” and all its versions will be deleted for everyone.`, "Delete"))) return;
    try {
      await api.deleteDocument(circleId!, doc.id);
      toast("Deleted.");
      load();
    } catch (err) {
      notify("Couldn't delete it", errorText(err));
    }
  }

  async function view(doc: CareDocument, version?: number) {
    try {
      await openDocument(circleId!, doc, version);
    } catch (err) {
      notify("Couldn't open it", errorText(err));
    }
  }

  if (!docs) {
    return (
      <SafeAreaView style={styles.center} edges={["bottom"]}>
        {error ? <Banner tone="attention" text={error} /> : <ActivityIndicator color={COLORS.primary} />}
      </SafeAreaView>
    );
  }

  const others = members.filter((m) => m.user.id !== meId);
  const nameOf = (id: string) => firstName(members.find((m) => m.user.id === id)?.user.name);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.canvas }} edges={["bottom"]}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => (setRefreshing(true), load())} />}
      >
        {error && <Banner tone="attention" text={error} />}

        {canEdit && !file && (
          <Pressable accessibilityRole="button" onPress={choose} style={({ pressed }) => [styles.addCard, pressed && { backgroundColor: COLORS.primarySoft }]}>
            <View style={styles.addIcon}>
              <Ionicons name="cloud-upload-outline" size={24} color={COLORS.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={TYPE.bodyStrong}>Add a document</Text>
              <Text style={TYPE.meta}>A PDF or photo, up to 10 MB. You choose who can see it.</Text>
            </View>
          </Pressable>
        )}

        {file && (
          <View style={[styles.card, styles.picked]}>
            <View style={styles.row}>
              <Ionicons name="document-attach-outline" size={22} color={COLORS.primary} />
              <Text style={[TYPE.bodyStrong, { flex: 1 }]} numberOfLines={1}>
                {file.name}
              </Text>
              <IconButton icon="close" label="Choose a different file" onPress={() => setFile(null)} />
            </View>
            <Text style={TYPE.label}>Name</Text>
            <TextInput
              accessibilityLabel="Document name"
              style={styles.input}
              value={title}
              onChangeText={setTitle}
              placeholder="e.g. Clinic referral letter"
              placeholderTextColor={COLORS.textMuted}
              maxLength={120}
            />
            <Text style={TYPE.label}>Type</Text>
            <View style={styles.wrap}>
              {(Object.keys(CATEGORY) as DocumentCategory[]).map((c) => (
                <Chip key={c} label={CATEGORY[c].label} icon={CATEGORY[c].icon} selected={category === c} onPress={() => setCategory(c)} />
              ))}
            </View>
            <Text style={TYPE.label}>Who can see it?</Text>
            <View style={styles.wrap}>
              {(Object.keys(VISIBILITY) as DocumentVisibility[]).map((v) => (
                <Chip key={v} label={VISIBILITY[v].label} icon={VISIBILITY[v].icon} selected={visibility === v} onPress={() => setVisibility(v)} />
              ))}
            </View>
            {visibility === "SELECTED" && (
              <View style={styles.wrap}>
                {others.map((m) => (
                  <Chip
                    key={m.user.id}
                    label={firstName(m.user.name)}
                    selected={allowed.includes(m.user.id)}
                    onPress={() => setAllowed((a) => (a.includes(m.user.id) ? a.filter((x) => x !== m.user.id) : [...a, m.user.id]))}
                  />
                ))}
              </View>
            )}
            <Text style={TYPE.meta}>
              Files are encrypted and only open inside CareConnect for the people allowed. Someone who opens a file could still save a copy on their phone.
            </Text>
            <Button label="Upload" icon="cloud-upload-outline" onPress={upload} loading={uploading === "new"} />
          </View>
        )}

        {docs.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="folder-open-outline" size={36} color={COLORS.primary} />
            <Text style={TYPE.cardTitle}>No documents yet</Text>
            <Text style={[TYPE.meta, { textAlign: "center" }]}>Keep clinic letters, ID copies and medical aid cards here so the right people can find them.</Text>
          </View>
        ) : (
          docs.map((d) => {
            const mine = d.uploadedBy?.id === meId;
            const canManage = mine || role === "COORDINATOR";
            const expanded = openId === d.id;
            const vis = VISIBILITY[d.visibility];
            return (
              <View key={d.id} style={styles.card}>
                <Pressable accessibilityRole="button" accessibilityLabel={`Open ${d.title}`} onPress={() => view(d)} style={styles.row}>
                  <View style={styles.docIcon}>
                    <Ionicons name={CATEGORY[d.category]?.icon ?? "document-outline"} size={22} color={COLORS.primary} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={TYPE.bodyStrong}>{d.title}</Text>
                    <Text style={TYPE.meta}>
                      {CATEGORY[d.category]?.label ?? "Other"} · {d.current ? fileSize(d.current.size) : ""} · {ago(d.updatedAt)}
                    </Text>
                  </View>
                  <Ionicons name="open-outline" size={20} color={COLORS.primary} />
                </Pressable>
                <View style={styles.wrap}>
                  <Pill
                    label={d.visibility === "SELECTED" ? `Only ${[d.uploadedBy?.id === meId ? "you" : firstName(d.uploadedBy?.name), ...d.allowedUserIds.map((id) => (id === meId ? "you" : nameOf(id)))].join(", ")}` : vis.label}
                    icon={vis.icon}
                    color={d.visibility === "ALL" ? COLORS.textSecondary : COLORS.primary}
                    bg={d.visibility === "ALL" ? COLORS.surfaceMuted : COLORS.primarySoft}
                  />
                  {d.versions.length > 1 && (
                    <Button label={expanded ? "Hide history" : `${d.versions.length} versions`} variant="quiet" onPress={() => setOpenId(expanded ? null : d.id)} />
                  )}
                </View>
                {expanded &&
                  d.versions.map((v) => (
                    <Pressable key={v.id} accessibilityRole="button" onPress={() => view(d, v.version)} style={styles.version}>
                      <Text style={TYPE.body}>
                        Version {v.version} · {v.uploadedBy?.id === meId ? "you" : firstName(v.uploadedBy?.name)} · {ago(v.createdAt)}
                      </Text>
                    </Pressable>
                  ))}
                {canManage && (
                  <View style={styles.wrap}>
                    <Button label="Replace file" icon="swap-horizontal-outline" variant="quiet" onPress={() => replace(d)} loading={uploading === d.id} />
                    <Button label="Delete" icon="trash-outline" variant="quiet" onPress={() => remove(d)} />
                  </View>
                )}
              </View>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: SPACE.xl, backgroundColor: COLORS.canvas },
  content: { padding: SPACE.xl, gap: SPACE.md, paddingBottom: 48 },
  addCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
    padding: SPACE.lg,
    borderRadius: RADIUS.lg,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: COLORS.primary,
    backgroundColor: COLORS.surface,
  },
  addIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: COLORS.primarySoft, alignItems: "center", justifyContent: "center" },
  card: { gap: SPACE.sm, padding: SPACE.lg, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  picked: { borderColor: COLORS.primary, borderWidth: 1.5 },
  row: { flexDirection: "row", alignItems: "center", gap: SPACE.md, minHeight: TOUCH },
  docIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: COLORS.primarySoft, alignItems: "center", justifyContent: "center" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm, alignItems: "center" },
  version: { minHeight: 40, justifyContent: "center", paddingLeft: SPACE.sm, borderLeftWidth: 2, borderLeftColor: COLORS.border },
  input: {
    minHeight: TOUCH,
    paddingHorizontal: SPACE.md + 2,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surface,
    fontFamily: FONTS.regular,
    fontSize: 16,
    color: COLORS.textPrimary,
  },
  empty: { alignItems: "center", gap: SPACE.sm, padding: SPACE.xl, borderRadius: RADIUS.lg, borderWidth: 1, borderStyle: "dashed", borderColor: COLORS.borderStrong },
});
