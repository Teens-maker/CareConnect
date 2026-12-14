import type { HandoffMood, ShiftCategory } from "./api";

/**
 * CareConnect design tokens. Purple is Infinity Cybertech's brand colour.
 * Teal means done, amber means unresolved, red means urgent or destructive.
 * Colour never carries meaning alone: always pair it with words or an icon.
 */
export const COLORS = {
  primary: "#5B2B90",
  primaryDark: "#3F1D66",
  primaryPressed: "#4A2276",
  primarySoft: "#F2ECF8", // selected panels, active tab pill
  primaryTint: "#EFE7FA",
  onPrimary: "#FFFFFF",
  onPrimaryMuted: "#E9DEF7",

  canvas: "#F7F5FA",
  surface: "#FFFFFF",
  surfaceMuted: "#FAF8FC",
  border: "#ECE7F2",
  borderStrong: "#DCD4E6",
  divider: "#F0ECF5",

  textPrimary: "#1D1A22",
  textSecondary: "#5E5869",
  textMuted: "#6B6577", // still 4.5:1 on white

  done: "#0F766E",
  doneText: "#0F5C56",
  doneBg: "#DDF1EE",
  attention: "#B45309",
  attentionText: "#8A4B08",
  attentionBg: "#FDF3E4",
  danger: "#B42318",
  dangerBg: "#FDECEA",
  dark: "#1D1A22",
};

/** Plus Jakarta Sans. On Android, custom fonts ignore fontWeight, so pick the family per weight. */
export const FONTS = {
  regular: "PlusJakartaSans_400Regular",
  medium: "PlusJakartaSans_500Medium",
  semibold: "PlusJakartaSans_600SemiBold",
  bold: "PlusJakartaSans_700Bold",
  extrabold: "PlusJakartaSans_800ExtraBold",
};

export const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, section: 28 };
export const RADIUS = { sm: 10, md: 14, lg: 18, xl: 22, pill: 999 };

/** Minimum touch target. */
export const TOUCH = 48;

export const TYPE = {
  display: { fontFamily: FONTS.extrabold, fontSize: 27, lineHeight: 33, letterSpacing: -0.4, color: COLORS.textPrimary },
  title: { fontFamily: FONTS.bold, fontSize: 20, lineHeight: 26, color: COLORS.textPrimary },
  section: { fontFamily: FONTS.extrabold, fontSize: 18, lineHeight: 24, color: COLORS.textPrimary },
  cardTitle: { fontFamily: FONTS.bold, fontSize: 17, lineHeight: 23, color: COLORS.textPrimary },
  body: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 23, color: COLORS.textPrimary },
  bodyStrong: { fontFamily: FONTS.semibold, fontSize: 16, lineHeight: 23, color: COLORS.textPrimary },
  meta: { fontFamily: FONTS.medium, fontSize: 14, lineHeight: 20, color: COLORS.textSecondary },
  label: { fontFamily: FONTS.semibold, fontSize: 14, lineHeight: 20, color: COLORS.textSecondary },
  small: { fontFamily: FONTS.bold, fontSize: 12, lineHeight: 16, color: COLORS.textSecondary },
} as const;

export const CATEGORY_META: Record<ShiftCategory, { label: string; icon: any; color: string; bg: string }> = {
  MEDICATION: { label: "Medicine", icon: "medkit-outline", color: COLORS.primary, bg: COLORS.primarySoft },
  SHIFT: { label: "Care visit", icon: "heart-outline", color: COLORS.primary, bg: COLORS.primarySoft },
  APPOINTMENT: { label: "Appointment", icon: "calendar-outline", color: COLORS.primary, bg: COLORS.primarySoft },
  ERRAND: { label: "Errand", icon: "bag-handle-outline", color: COLORS.primary, bg: COLORS.primarySoft },
  TRANSPORT: { label: "Lift", icon: "car-outline", color: COLORS.primary, bg: COLORS.primarySoft },
};

export const MOOD_META: Record<HandoffMood, { label: string; icon: any; color: string; bg: string }> = {
  GOOD: { label: "Doing well", icon: "happy-outline", color: COLORS.doneText, bg: COLORS.doneBg },
  FAIR: { label: "Fair or tired", icon: "partly-sunny-outline", color: COLORS.attentionText, bg: COLORS.attentionBg },
  NEEDS_ATTENTION: { label: "Needs attention", icon: "alert-circle-outline", color: COLORS.danger, bg: COLORS.dangerBg },
};

/** How roles read in the app. The database keeps COORDINATOR / MEMBER / VIEWER. */
export const ROLE_META: Record<string, { label: string; description: string; color: string; bg: string }> = {
  COORDINATOR: { label: "Coordinator", description: "Organises the plan", color: COLORS.onPrimary, bg: COLORS.primary },
  MEMBER: { label: "Helper", description: "Can be asked to do tasks", color: COLORS.doneText, bg: COLORS.doneBg },
  VIEWER: { label: "View only", description: "Sees updates, can't change them", color: COLORS.textSecondary, bg: COLORS.divider },
};

export function roleMeta(role?: string | null) {
  return ROLE_META[role ?? ""] ?? ROLE_META.MEMBER;
}

/** Soft, distinct avatar colours, picked consistently from a person's id. */
const AVATAR_PALETTE = [
  { bg: "#EFE7FA", fg: "#5B2B90" },
  { bg: "#DDF1EE", fg: "#0F5C56" },
  { bg: "#FCEBD8", fg: "#8A4B08" },
  { bg: "#E3ECFA", fg: "#1E4E8C" },
  { bg: "#F9E3EC", fg: "#8C1D4A" },
  { bg: "#F0ECF5", fg: "#4A3F5C" },
];

export function avatarColors(seed?: string | null) {
  if (!seed) return AVATAR_PALETTE[5];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
}

export function getInitials(name?: string | null): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function firstName(name?: string | null): string {
  return name?.trim().split(/\s+/)[0] || "there";
}

export function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
}

export function formatDay(date: Date): string {
  return date.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
}

export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}
