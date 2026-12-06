import { HandoffMood, ShiftCategory } from "./api";

export const COLORS = {
  primary: "#0B192C",       // Deep Navy Header & Primary CTA
  primarySoft: "#1E293B",
  accent: "#0D9488",        // Clinical Teal Accent
  accentLight: "#CCFBF1",
  accentText: "#0F766E",
  canvas: "#F4F6F9",        // Soft App Background
  surface: "#FFFFFF",       // Elevated Card Surface
  surfaceMuted: "#F8FAFC",
  border: "#E2E8F0",
  borderStrong: "#CBD5E1",
  textPrimary: "#0F172A",
  textSecondary: "#475569",
  textMuted: "#94A3B8",
  danger: "#DC2626",
  dangerBg: "#FEE2E2",
};

export const CATEGORY_META: Record<
  ShiftCategory,
  { label: string; icon: any; color: string; bg: string }
> = {
  MEDICATION: {
    label: "Medication",
    icon: "medkit-outline",
    color: "#DC2626",
    bg: "#FEE2E2",
  },
  SHIFT: {
    label: "Care Shift",
    icon: "heart-outline",
    color: "#0284C7",
    bg: "#E0F2FE",
  },
  APPOINTMENT: {
    label: "Appointment",
    icon: "calendar-outline",
    color: "#7C3AED",
    bg: "#EDE9FE",
  },
  ERRAND: {
    label: "Errand",
    icon: "bag-handle-outline",
    color: "#D97706",
    bg: "#FEF3C7",
  },
};

export const MOOD_META: Record<
  HandoffMood,
  { label: string; icon: any; color: string; bg: string }
> = {
  GOOD: {
    label: "Doing Well",
    icon: "happy-outline",
    color: "#059669",
    bg: "#D1FAE5",
  },
  FAIR: {
    label: "Fair / Tired",
    icon: "partly-sunny-outline",
    color: "#D97706",
    bg: "#FEF3C7",
  },
  NEEDS_ATTENTION: {
    label: "Needs Attention",
    icon: "alert-circle-outline",
    color: "#DC2626",
    bg: "#FEE2E2",
  },
};

export function getInitials(name?: string | null): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}