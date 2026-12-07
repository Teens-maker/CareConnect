import { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { avatarColors, COLORS, FONTS, getInitials, RADIUS, SPACE, TOUCH, TYPE } from "../lib/theme";

type IconName = keyof typeof Ionicons.glyphMap;

/** Standard tab screen: safe area, scrolling, pull to refresh. */
export function Screen({
  children,
  refreshing,
  onRefresh,
  footer,
}: {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  footer?: ReactNode;
}) {
  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <ScrollView
        contentContainerStyle={styles.screenContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          onRefresh ? (
            <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={COLORS.primary} />
          ) : undefined
        }
      >
        {children}
      </ScrollView>
      {footer}
    </SafeAreaView>
  );
}

export function LoadingScreen() {
  return (
    <SafeAreaView style={[styles.screen, styles.centered]}>
      <ActivityIndicator size="large" color={COLORS.primary} />
    </SafeAreaView>
  );
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "quiet" | "onPrimary" | "outlineOnPrimary" | "danger";
  icon?: IconName;
  disabled?: boolean;
  loading?: boolean;
  full?: boolean;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
};

const BUTTON_COLORS = {
  primary: { bg: COLORS.primary, fg: COLORS.onPrimary, border: COLORS.primary },
  secondary: { bg: COLORS.surface, fg: COLORS.primary, border: COLORS.primary },
  quiet: { bg: "transparent", fg: COLORS.primary, border: "transparent" },
  onPrimary: { bg: COLORS.surface, fg: COLORS.primary, border: COLORS.surface },
  outlineOnPrimary: { bg: "transparent", fg: COLORS.onPrimary, border: "#B99BDD" },
  danger: { bg: COLORS.dangerBg, fg: COLORS.danger, border: COLORS.dangerBg },
};

export function Button({
  label,
  onPress,
  variant = "primary",
  icon,
  disabled,
  loading,
  full,
  accessibilityHint,
  style,
}: ButtonProps) {
  const c = BUTTON_COLORS[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled || !!loading, busy: !!loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: c.bg, borderColor: c.border },
        variant === "quiet" && styles.buttonQuiet,
        full && { alignSelf: "stretch" },
        (pressed || disabled) && { opacity: 0.6 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={c.fg} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={18} color={c.fg} />}
          <Text style={[styles.buttonText, { color: c.fg }]}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

export function IconButton({
  icon,
  label,
  onPress,
  tone = "default",
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  tone?: "default" | "primary" | "danger";
}) {
  const color = tone === "danger" ? COLORS.danger : tone === "primary" ? COLORS.onPrimary : COLORS.primary;
  const bg = tone === "danger" ? COLORS.dangerBg : tone === "primary" ? COLORS.primary : COLORS.primarySoft;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [styles.iconButton, { backgroundColor: bg }, pressed && { opacity: 0.7 }]}
    >
      <Ionicons name={icon} size={22} color={color} />
    </Pressable>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Chip({
  label,
  selected,
  onPress,
  icon,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  icon?: IconName;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipSelected]}
    >
      {icon && <Ionicons name={icon} size={16} color={selected ? COLORS.onPrimary : COLORS.textSecondary} />}
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </Pressable>
  );
}

export function SectionHeader({ title, count, action }: { title: string; count?: number; action?: ReactNode }) {
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.row}>
        <Text accessibilityRole="header" style={TYPE.section}>
          {title}
        </Text>
        {count !== undefined && (
          <View style={styles.countBadge}>
            <Text style={styles.countText}>{count}</Text>
          </View>
        )}
      </View>
      {action}
    </View>
  );
}

export function Avatar({ name, seed, size = 36 }: { name?: string | null; seed?: string | null; size?: number }) {
  const c = avatarColors(seed ?? name);
  return (
    <View
      accessible={false}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: c.bg,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text style={{ color: c.fg, fontFamily: FONTS.bold, fontSize: Math.round(size * 0.36) }}>{getInitials(name)}</Text>
    </View>
  );
}

export function Pill({ label, color, bg, icon }: { label: string; color: string; bg: string; icon?: IconName }) {
  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      {icon && <Ionicons name={icon} size={14} color={color} />}
      <Text style={[styles.pillText, { color }]}>{label}</Text>
    </View>
  );
}

export function Banner({ text, tone = "info", icon }: { text: string; tone?: "info" | "attention"; icon?: IconName }) {
  const attention = tone === "attention";
  return (
    <View
      accessibilityRole="alert"
      style={[styles.banner, { backgroundColor: attention ? COLORS.attentionBg : COLORS.primarySoft }]}
    >
      <Ionicons
        name={icon ?? (attention ? "alert-circle-outline" : "information-circle-outline")}
        size={20}
        color={attention ? COLORS.attentionText : COLORS.primary}
      />
      <Text style={[TYPE.meta, { flex: 1, color: attention ? COLORS.attentionText : COLORS.primaryDark }]}>{text}</Text>
    </View>
  );
}

export function EmptyState({ icon, title, body }: { icon: IconName; title: string; body: string }) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Ionicons name={icon} size={26} color={COLORS.primary} />
      </View>
      <Text style={[TYPE.cardTitle, { textAlign: "center" }]}>{title}</Text>
      <Text style={[TYPE.meta, { textAlign: "center" }]}>{body}</Text>
    </View>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.canvas },
  screenContent: { padding: SPACE.xl, paddingBottom: 96, gap: SPACE.md },
  centered: { alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  button: {
    minHeight: TOUCH,
    paddingHorizontal: SPACE.lg,
    borderRadius: RADIUS.md,
    borderWidth: 1.5,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SPACE.sm,
  },
  buttonQuiet: { paddingHorizontal: SPACE.sm },
  buttonText: { fontFamily: FONTS.bold, fontSize: 15 },
  iconButton: {
    width: TOUCH,
    height: TOUCH,
    borderRadius: RADIUS.md,
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACE.lg,
  },
  chip: {
    minHeight: 44,
    paddingHorizontal: SPACE.md + 2,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surface,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  chipSelected: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { fontFamily: FONTS.semibold, fontSize: 15, color: COLORS.textPrimary },
  chipTextSelected: { color: COLORS.onPrimary },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: SPACE.lg,
  },
  countBadge: {
    minWidth: 24,
    height: 24,
    paddingHorizontal: 7,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  countText: { fontFamily: FONTS.bold, fontSize: 13, color: COLORS.primary },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
  },
  pillText: { fontFamily: FONTS.bold, fontSize: 12 },
  banner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACE.sm,
    padding: SPACE.md,
    borderRadius: RADIUS.md,
  },
  empty: {
    alignItems: "center",
    gap: SPACE.sm,
    padding: SPACE.xxl,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surface,
  },
  emptyIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: COLORS.primarySoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: SPACE.xs,
  },
});
