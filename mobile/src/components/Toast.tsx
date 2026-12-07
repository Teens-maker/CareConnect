import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { COLORS, FONTS, RADIUS, SPACE } from "../lib/theme";

type ToastOptions = { actionLabel?: string; onAction?: () => void; duration?: number };
type ToastState = { message: string } & ToastOptions;

const ToastContext = createContext<(message: string, options?: ToastOptions) => void>(() => {});

/** Short confirmation at the bottom of the screen, with an optional Undo. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();

  const show = useCallback((message: string, options: ToastOptions = {}) => {
    if (timer.current) clearTimeout(timer.current);
    setToast({ message, ...options });
    AccessibilityInfo.announceForAccessibility?.(message);
    timer.current = setTimeout(() => setToast(null), options.duration ?? (options.onAction ? 5000 : 2800));
  }, []);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast && (
        <View pointerEvents="box-none" style={[styles.wrap, { bottom: insets.bottom + 84 }]}>
          <View accessibilityRole="alert" style={styles.toast}>
            <Text style={styles.text}>{toast.message}</Text>
            {toast.actionLabel && toast.onAction && (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setToast(null);
                  toast.onAction?.();
                }}
                style={styles.action}
              >
                <Text style={styles.actionText}>{toast.actionLabel}</Text>
              </Pressable>
            )}
          </View>
        </View>
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: SPACE.xl, right: SPACE.xl },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
    minHeight: 52,
    paddingLeft: SPACE.lg,
    paddingRight: SPACE.sm,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.dark,
  },
  text: { flex: 1, fontFamily: FONTS.medium, fontSize: 15, lineHeight: 21, color: "#FFFFFF", paddingVertical: SPACE.md },
  action: { minHeight: 44, paddingHorizontal: SPACE.md, justifyContent: "center" },
  actionText: { fontFamily: FONTS.bold, fontSize: 15, color: "#D9C4F2" },
});
