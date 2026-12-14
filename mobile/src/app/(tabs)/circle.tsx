import { useEffect, useState } from "react";
import { Platform, Pressable, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api, WEB, CircleInvite, CircleMemberInfo, CircleRole, EmergencyContact, SharingBasis } from "../../lib/api";
import { SHARING_LABELS } from "../../lib/files";
import { callNumber, confirm, errorText, notify, openDirections, openSms, openWhatsApp } from "../../lib/actions";
import { useCircle } from "../../lib/useCircle";
import { ago, firstName } from "../../lib/tasks";
import { COLORS, FONTS, RADIUS, ROLE_META, roleMeta, SPACE, TOUCH, TYPE } from "../../lib/theme";
import { CircleHeader } from "../../components/CircleHeader";
import { useToast } from "../../components/Toast";
import { Avatar, Banner, Button, Chip, LoadingScreen, Pill, Screen, SectionHeader } from "../../components/ui";

const DAY = 24 * 3600 * 1000;

function maskPhone(p: string) {
  return p.length > 7 ? `${p.slice(0, 6)} *** ${p.slice(-4)}` : p;
}

function inviteMessage(sender: string, recipient: string, code: string) {
  return (
    `${sender} invited you to help care for ${recipient} on CareConnect.\n\n` +
    `Tap to join: ${WEB.join(code)}\n\n` +
    `Or open CareConnect, choose "I have an invite code" and enter: ${code}\n\n` +
    `The code works once and expires in 48 hours.`
  );
}

export default function CircleScreen() {
  const { data, user, loading, refreshing, refresh, reload, error, role, canEdit } = useCircle();
  const toast = useToast();
  const [editingRecipient, setEditingRecipient] = useState(false);
  const [recipientForm, setRecipientForm] = useState({
    name: "",
    prefs: "",
    sharing: "",
    address: "",
    directions: "",
    basis: null as SharingBasis | null,
  });
  const [inviting, setInviting] = useState(false);
  const [phone, setPhone] = useState("+27 ");
  const [inviteRole, setInviteRole] = useState<"MEMBER" | "VIEWER">("MEMBER");
  const [managing, setManaging] = useState<string | null>(null);
  const [addingContact, setAddingContact] = useState(false);
  const [contactForm, setContactForm] = useState({ name: "", phone: "", relationship: "" });
  const [busy, setBusy] = useState(false);
  const params = useLocalSearchParams<{ invite?: string; contact?: string; home?: string }>();
  const [wantsHomeEdit, setWantsHomeEdit] = useState(false);

  // Today's quick actions open this tab with a form already open.
  useEffect(() => {
    if (params.invite === "1") setInviting(true);
    if (params.contact === "1") setAddingContact(true);
    if (params.home === "1") setWantsHomeEdit(true);
    if (params.invite || params.contact || params.home) router.setParams({ invite: undefined, contact: undefined, home: undefined });
  }, [params.invite, params.contact, params.home]);

  if (loading) return <LoadingScreen />;
  if (!data) {
    return (
      <Screen onRefresh={refresh} refreshing={refreshing}>
        <Banner tone="attention" text={error?.message ?? "Couldn't load your circle."} />
        <Button label="Try again" onPress={reload} />
      </Screen>
    );
  }

  const { circle } = data;
  const isCoordinator = role === "COORDINATOR";
  const recipientFirst = firstName(circle.careRecipientName);
  function startEditRecipient() {
    setRecipientForm({
      name: circle.careRecipientName,
      prefs: circle.recipientPreferences ?? "",
      sharing: circle.sharingAgreement ?? "",
      address: circle.homeAddress ?? "",
      directions: circle.homeDirections ?? "",
      basis: circle.sharingBasis ?? null,
    });
    setEditingRecipient(true);
  }
  if (wantsHomeEdit && isCoordinator) {
    setWantsHomeEdit(false);
    startEditRecipient();
  }
  async function shareAddress() {
    const address = circle.homeAddress ?? "";
    const text = [`${circle.careRecipientName}'s home: ${address}`, circle.homeDirections].filter(Boolean).join("\n");
    if (Platform.OS === "web") {
      try {
        await navigator.clipboard.writeText(text);
        toast("Address copied.");
      } catch {
        toast(address);
      }
      return;
    }
    await Share.share({ message: text });
  }

  async function run(fn: () => Promise<unknown>, success: string) {
    setBusy(true);
    try {
      await fn();
      toast(success);
      reload();
      return true;
    } catch (err) {
      notify("That didn't work", errorText(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function sendInvite(channel: "whatsapp" | "sms") {
    setBusy(true);
    try {
      const invite = await api.createInvite(circle.id, phone, inviteRole);
      const text = inviteMessage(firstName(user?.name), circle.careRecipientName, invite.code);
      if (channel === "whatsapp") await openWhatsApp(invite.phone, text);
      else await openSms(invite.phone, text);
      setInviting(false);
      setPhone("+27 ");
      toast("Invite sent. They'll appear here when they join.");
      reload();
    } catch (err) {
      notify("Couldn't create the invite", errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function shareCode() {
    const text = inviteMessage(firstName(user?.name), circle.careRecipientName, code);
    if (Platform.OS === "web") {
      try {
        await navigator.clipboard.writeText(circle.inviteCode);
        toast(`Code ${code} copied.`);
      } catch {
        toast(`The family code is ${code}.`);
      }
      return;
    }
    await Share.share({ message: text.replace("The code works once and expires in 48 hours.", "") });
  }

  async function resend(invite: CircleInvite) {
    if (!invite.code) return;
    await openWhatsApp(invite.phone, inviteMessage(firstName(user?.name), circle.careRecipientName, invite.code));
  }

  async function removeMember(m: CircleMemberInfo) {
    const ok = await confirm(
      `Remove ${firstName(m.user.name)}?`,
      `They will lose access to ${recipientFirst}'s circle straight away. Tasks they have go back to "nobody has this yet".`,
      "Remove"
    );
    if (ok && (await run(() => api.removeMember(circle.id, m.id), `${firstName(m.user.name)} was removed.`))) setManaging(null);
  }

  const members = [...circle.members].sort((a, b) =>
    a.user.id === user?.id ? -1 : b.user.id === user?.id ? 1 : a.user.name.localeCompare(b.user.name)
  );
  const code = `${circle.inviteCode.slice(0, 4)} ${circle.inviteCode.slice(4)}`;

  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <CircleHeader recipientName={circle.careRecipientName} circleId={circle.id} />
      {error && <Banner tone="attention" text={`${error.message} This may be out of date.`} />}

      <View>
        <Text style={[TYPE.meta, { fontSize: 15 }]}>
          {circle.members.length} {circle.members.length === 1 ? "person" : "people"} · {circle.name}
        </Text>
        <Text accessibilityRole="header" style={TYPE.display}>
          {recipientFirst}'s circle
        </Text>
      </View>

      {/* The person this circle is for */}
      <View style={styles.recipient}>
        <View style={styles.row}>
          <Avatar name={circle.careRecipientName} seed={circle.id} size={56} />
          <View style={{ flex: 1 }}>
            <Text style={TYPE.title}>{circle.careRecipientName}</Text>
            <Text style={[TYPE.meta, { color: COLORS.primaryDark }]}>The person this circle is for</Text>
          </View>
        </View>
        {editingRecipient ? (
          <View style={{ gap: SPACE.sm }}>
            <Field label="Name" value={recipientForm.name} onChange={(v) => setRecipientForm((f) => ({ ...f, name: v }))} />
            <Field
              label={`What ${recipientFirst} prefers`}
              placeholder="e.g. Calls in the morning, in isiXhosa"
              value={recipientForm.prefs}
              onChange={(v) => setRecipientForm((f) => ({ ...f, prefs: v }))}
              multiline
            />
            <Text style={TYPE.label}>How you have permission to share</Text>
            <View style={styles.rowWrap}>
              {(Object.keys(SHARING_LABELS) as SharingBasis[]).map((b) => (
                <Chip
                  key={b}
                  label={SHARING_LABELS[b]}
                  selected={recipientForm.basis === b}
                  onPress={() => setRecipientForm((f) => ({ ...f, basis: f.basis === b ? null : b }))}
                />
              ))}
            </View>
            <Field
              label={`What ${recipientFirst} agreed to share`}
              placeholder="e.g. Plan, tasks and contacts. Not documents."
              value={recipientForm.sharing}
              onChange={(v) => setRecipientForm((f) => ({ ...f, sharing: v }))}
              multiline
            />
            <Field
              label="Home address"
              placeholder="e.g. 12 Ndlovu Street, NU 5, Mdantsane"
              value={recipientForm.address}
              onChange={(v) => setRecipientForm((f) => ({ ...f, address: v }))}
            />
            <Field
              label="How to find the house (optional)"
              placeholder="e.g. Blue gate opposite the spaza. Key with Mrs Dube next door."
              value={recipientForm.directions}
              onChange={(v) => setRecipientForm((f) => ({ ...f, directions: v }))}
              multiline
            />
            <Text style={TYPE.meta}>Everyone in the circle can see the address. Check {recipientFirst} is happy with that.</Text>
            <View style={styles.rowWrap}>
              <Button
                label="Save"
                loading={busy}
                onPress={async () => {
                  const ok = await run(
                    () =>
                      api.updateRecipient(circle.id, {
                        careRecipientName: recipientForm.name.trim() || circle.careRecipientName,
                        recipientPreferences: recipientForm.prefs.trim() || null,
                        sharingAgreement: recipientForm.sharing.trim() || null,
                        sharingBasis: recipientForm.basis,
                        homeAddress: recipientForm.address.trim() || null,
                        homeDirections: recipientForm.directions.trim() || null,
                      }),
                    "Saved."
                  );
                  if (ok) setEditingRecipient(false);
                }}
              />
              <Button label="Cancel" variant="quiet" onPress={() => setEditingRecipient(false)} />
            </View>
          </View>
        ) : (
          <>
            <View style={{ gap: 6 }}>
              <Text style={styles.recipientLine}>
                {circle.recipientPreferences ? `Prefers: ${circle.recipientPreferences}` : `No preferences recorded yet.`}
              </Text>
              <Text style={styles.recipientLine}>
                {circle.sharingAgreement ? `Agreed to share: ${circle.sharingAgreement}` : `What ${recipientFirst} agreed to share isn't recorded yet.`}
              </Text>
              {!!circle.sharingBasis && <Text style={styles.recipientLine}>Basis: {SHARING_LABELS[circle.sharingBasis]}</Text>}
            </View>
            {circle.homeAddress ? (
              <View style={styles.home}>
                <View style={styles.row}>
                  <View style={styles.homeIcon}>
                    <Ionicons name="home" size={20} color={COLORS.primary} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={TYPE.label}>{recipientFirst}'s home</Text>
                    <Text style={TYPE.bodyStrong} selectable>
                      {circle.homeAddress}
                    </Text>
                    {!!circle.homeDirections && <Text style={TYPE.meta}>{circle.homeDirections}</Text>}
                  </View>
                </View>
                <View style={styles.rowWrap}>
                  <Button label="Directions" icon="navigate" onPress={() => openDirections(circle.homeAddress!)} />
                  <Button
                    label={Platform.OS === "web" ? "Copy" : "Share"}
                    icon={Platform.OS === "web" ? "copy-outline" : "share-outline"}
                    variant="secondary"
                    onPress={shareAddress}
                  />
                </View>
              </View>
            ) : isCoordinator ? (
              <Button label={`Add ${recipientFirst}'s home address`} icon="home-outline" variant="secondary" onPress={startEditRecipient} />
            ) : (
              <Text style={styles.recipientLine}>{recipientFirst}'s home address hasn't been added yet.</Text>
            )}
            <View style={styles.rowWrap}>
              <Button label={`See ${recipientFirst}'s view`} variant="quiet" icon="phone-portrait-outline" onPress={() => router.push("/for-me")} />
              {isCoordinator && (
                <Button
                  label="Edit"
                  variant="quiet"
                  icon="create-outline"
                  onPress={startEditRecipient}
                />
              )}
            </View>
          </>
        )}
      </View>

      {/* People */}
      <SectionHeader
        title="People helping"
        action={
          isCoordinator ? (
            <Button label={inviting ? "Close" : "Invite"} icon={inviting ? undefined : "add"} variant="secondary" onPress={() => setInviting((v) => !v)} />
          ) : null
        }
      />

      {inviting && (
        <View style={[styles.card, styles.active]}>
          <Field label="Their cellphone number" value={phone} onChange={setPhone} keyboardType="phone-pad" />
          <Text style={TYPE.label}>What can they do?</Text>
          <View style={styles.roleGrid} accessibilityRole="radiogroup">
            {(["MEMBER", "VIEWER"] as const).map((r) => {
              const selected = inviteRole === r;
              return (
                <Pressable
                  key={r}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => setInviteRole(r)}
                  style={[styles.roleCard, selected && styles.roleCardSelected]}
                >
                  <Text style={TYPE.bodyStrong}>{ROLE_META[r].label}</Text>
                  <Text style={TYPE.meta}>{ROLE_META[r].description}</Text>
                </Pressable>
              );
            })}
          </View>
          <Button label="Send invite on WhatsApp" icon="logo-whatsapp" onPress={() => sendInvite("whatsapp")} loading={busy} full />
          <Button label="Send by SMS instead" variant="secondary" onPress={() => sendInvite("sms")} full />
          <Button label="Share the family code another way" variant="quiet" icon="share-outline" onPress={shareCode} />
          <Text style={TYPE.meta}>The code works once and expires in 48 hours. They sign in with their own account.</Text>
        </View>
      )}

      <View style={styles.list}>
        {members.map((m, i) => {
          const meta = roleMeta(m.role);
          const isMe = m.user.id === user?.id;
          const open = managing === m.id;
          return (
            <View key={m.id} style={i < members.length - 1 && styles.divider}>
              <Pressable
                accessibilityRole={isCoordinator && !isMe ? "button" : undefined}
                accessibilityHint={isCoordinator && !isMe ? "Change role or remove" : undefined}
                disabled={!isCoordinator || isMe}
                onPress={() => setManaging(open ? null : m.id)}
                style={styles.member}
              >
                <Avatar name={m.user.name} seed={m.user.id} size={42} />
                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <Text style={TYPE.bodyStrong}>
                    {m.user.name}
                    {isMe ? " (you)" : ""}
                  </Text>
                  <Text style={TYPE.meta}>{meta.description}</Text>
                </View>
                <Pill label={meta.label} color={meta.color} bg={meta.bg} />
              </Pressable>
              {open && (
                <View style={styles.manage}>
                  <View style={styles.rowWrap} accessibilityRole="radiogroup">
                    {(["COORDINATOR", "MEMBER", "VIEWER"] as CircleRole[]).map((r) => (
                      <Chip
                        key={r}
                        label={ROLE_META[r].label}
                        selected={m.role === r}
                        onPress={() => m.role !== r && run(() => api.changeRole(circle.id, m.id, r), `${firstName(m.user.name)} is now ${ROLE_META[r].label.toLowerCase()}.`)}
                      />
                    ))}
                  </View>
                  <Button label="Remove from circle" variant="danger" icon="person-remove-outline" onPress={() => removeMember(m)} />
                </View>
              )}
            </View>
          );
        })}
      </View>

      {circle.invites.length > 0 && (
        <>
          <SectionHeader title="Invites waiting" count={circle.invites.length} />
          <View style={styles.list}>
            {circle.invites.map((inv, i) => {
              const hoursLeft = Math.max(1, Math.round((new Date(inv.expiresAt).getTime() - Date.now()) / 3600000));
              return (
                <View key={inv.id} style={[styles.member, i < circle.invites.length - 1 && styles.divider]}>
                  <View style={styles.pendingIcon}>
                    <Ionicons name="paper-plane-outline" size={18} color={COLORS.attentionText} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={TYPE.bodyStrong}>{maskPhone(inv.phone)}</Text>
                    <Text style={TYPE.meta}>
                      {roleMeta(inv.role).label} · sent {ago(inv.createdAt)} · expires in {hoursLeft} h
                    </Text>
                    {isCoordinator && (
                      <View style={styles.rowWrap}>
                        <Button label="Send again" variant="quiet" onPress={() => resend(inv)} />
                        <Button label="Cancel invite" variant="quiet" onPress={() => run(() => api.cancelInvite(circle.id, inv.id), "Invite cancelled.")} />
                      </View>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        </>
      )}

      {isCoordinator && (
        <View style={styles.codeCard}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={TYPE.label}>Family code</Text>
            <Text style={styles.codeText} selectable>
              {code}
            </Text>
            <Text style={TYPE.meta}>Anyone with it joins as a helper.</Text>
          </View>
          <Button label={Platform.OS === "web" ? "Copy" : "Share"} icon={Platform.OS === "web" ? "copy-outline" : "share-outline"} variant="secondary" onPress={shareCode} />
        </View>
      )}

      {/* Emergency contacts */}
      <SectionHeader
        title="If something is wrong"
        action={canEdit ? <Button label={addingContact ? "Close" : "Add"} variant="quiet" onPress={() => setAddingContact((v) => !v)} /> : null}
      />
      {addingContact && (
        <View style={[styles.card, styles.active]}>
          <Field label="Name" placeholder="e.g. Neighbour, Mrs Gqola" value={contactForm.name} onChange={(v) => setContactForm((f) => ({ ...f, name: v }))} />
          <Field label="Phone" placeholder="e.g. 082 123 4567" keyboardType="phone-pad" value={contactForm.phone} onChange={(v) => setContactForm((f) => ({ ...f, phone: v }))} />
          <Field label="Who they are (optional)" placeholder="e.g. Family doctor" value={contactForm.relationship} onChange={(v) => setContactForm((f) => ({ ...f, relationship: v }))} />
          <Button
            label="Save contact"
            loading={busy}
            onPress={async () => {
              const ok = await run(
                () =>
                  api.addContact(circle.id, {
                    name: contactForm.name.trim(),
                    phone: contactForm.phone.trim(),
                    relationship: contactForm.relationship.trim() || undefined,
                  }),
                "Contact saved."
              );
              if (ok) {
                setAddingContact(false);
                setContactForm({ name: "", phone: "", relationship: "" });
              }
            }}
          />
        </View>
      )}
      {!!circle.homeAddress && (
        <View style={styles.ambulance}>
          <Ionicons name="medkit-outline" size={20} color={COLORS.danger} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={TYPE.label}>Address to give the ambulance</Text>
            <Text style={TYPE.bodyStrong} selectable>
              {circle.homeAddress}
            </Text>
            {!!circle.homeDirections && <Text style={TYPE.meta}>{circle.homeDirections}</Text>}
          </View>
        </View>
      )}
      <View style={styles.list}>
        <ContactRow name="Ambulance" detail="10177 · from a cellphone also 112" phone="10177" urgent />
        {circle.contacts.map((c) => (
          <ContactRow
            key={c.id}
            contact={c}
            name={c.name}
            phone={c.phone}
            detail={`${c.relationship ? c.relationship + " · " : ""}${c.phone}`}
            onChecked={canEdit ? () => run(() => api.checkContact(circle.id, c.id), "Marked as checked today.") : undefined}
          />
        ))}
      </View>
    </Screen>
  );
}

function ContactRow({
  name,
  detail,
  phone,
  urgent,
  contact,
  onChecked,
}: {
  name: string;
  detail: string;
  phone: string;
  urgent?: boolean;
  contact?: EmergencyContact;
  onChecked?: () => void;
}) {
  const stale = contact ? Date.now() - new Date(contact.lastCheckedAt).getTime() > 90 * DAY : false;
  return (
    <View style={[styles.member, styles.divider]}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={TYPE.bodyStrong}>{name}</Text>
        <Text style={TYPE.meta}>{detail}</Text>
        {contact && (
          <Text style={[TYPE.meta, stale && { color: COLORS.attentionText, fontFamily: FONTS.semibold }]}>
            Number last checked {ago(contact.lastCheckedAt)}
          </Text>
        )}
        {contact && onChecked && stale && (
          <Pressable accessibilityRole="button" onPress={onChecked} style={{ minHeight: 36, justifyContent: "center" }}>
            <Text style={[TYPE.meta, { color: COLORS.primary, fontFamily: FONTS.bold }]}>It's still correct</Text>
          </Pressable>
        )}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Call ${name}, ${phone}`}
        onPress={() => callNumber(phone)}
        style={[styles.call, { backgroundColor: urgent ? COLORS.dangerBg : COLORS.primarySoft }]}
      >
        <Ionicons name="call-outline" size={22} color={urgent ? COLORS.danger : COLORS.primary} />
      </Pressable>
    </View>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  multiline,
  keyboardType,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  multiline?: boolean;
  keyboardType?: "phone-pad" | "default";
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={TYPE.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        style={[styles.input, multiline && { minHeight: TOUCH * 1.6, paddingTop: SPACE.md, textAlignVertical: "top" }]}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={COLORS.textMuted}
        multiline={multiline}
        keyboardType={keyboardType}
        maxLength={multiline ? 1000 : 80}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  home: { gap: SPACE.md, padding: SPACE.md, borderRadius: RADIUS.md, backgroundColor: COLORS.surface },
  homeIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  ambulance: {
    flexDirection: "row",
    gap: SPACE.md,
    padding: SPACE.lg,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: "#F4C7C3",
    backgroundColor: COLORS.dangerBg,
  },
  codeCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
    padding: SPACE.lg,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primarySoft,
  },
  codeText: { fontFamily: FONTS.extrabold, fontSize: 24, letterSpacing: 3, color: COLORS.primaryDark },
  row: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
  rowWrap: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm, alignItems: "center" },
  recipient: { gap: SPACE.md, padding: SPACE.lg, borderRadius: RADIUS.xl, backgroundColor: COLORS.primarySoft },
  recipientLine: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 22, color: "#2E2638" },
  card: {
    gap: SPACE.md,
    padding: SPACE.lg,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  active: { borderColor: COLORS.primary, borderWidth: 1.5 },
  roleGrid: { flexDirection: "row", gap: SPACE.sm },
  roleCard: {
    flex: 1,
    minHeight: 72,
    padding: SPACE.md,
    borderRadius: RADIUS.md,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    gap: 2,
  },
  roleCardSelected: { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft },
  list: { borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface, overflow: "hidden" },
  member: { flexDirection: "row", alignItems: "center", gap: SPACE.md, paddingVertical: SPACE.md, paddingHorizontal: SPACE.lg },
  divider: { borderBottomWidth: 1, borderBottomColor: COLORS.divider },
  manage: { gap: SPACE.sm, paddingHorizontal: SPACE.lg, paddingBottom: SPACE.lg },
  pendingIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: COLORS.attentionBg,
    alignItems: "center",
    justifyContent: "center",
  },
  call: { width: TOUCH, height: TOUCH, borderRadius: RADIUS.md, alignItems: "center", justifyContent: "center" },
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
});
