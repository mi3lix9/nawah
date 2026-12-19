import { useEffect, useSyncExternalStore } from "react"
import { Pressable, StyleSheet, Text } from "react-native"
import Animated, { FadeOut, SlideInDown } from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useColors } from "../theme.ts"

// One toast at a time, like the web's: the newest replaces the last and clears after 4 s.
let current: { id: number; text: string; action?: { label: string; onPress: () => void } } | null = null
const listeners = new Set<() => void>()
const set = (next: typeof current) => ((current = next), listeners.forEach((l) => l()))

/** With `action`, a button in the toast (Invite link), and it stays a little longer. */
export const toast = (text: string, action?: { label: string; onPress: () => void }) =>
  set({ id: (current?.id ?? 0) + 1, text, ...(action ? { action } : {}) })

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e))

export const toastError = (e: unknown) => toast(errorMessage(e))

export const Toaster = () => {
  const c = useColors()
  const bottom = useSafeAreaInsets().bottom
  const t = useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => current,
  )
  useEffect(() => {
    if (!t) return
    const timer = setTimeout(() => current?.id === t.id && set(null), t.action ? 8000 : 4000)
    return () => clearTimeout(timer)
  }, [t])
  if (!t) return null
  if (t.action) {
    const action = t.action
    return (
      <Animated.View
        key={t.id}
        entering={SlideInDown.springify().damping(18).stiffness(220)}
        exiting={FadeOut.duration(160)}
        accessibilityLiveRegion="polite"
        style={[s.toast, s.row, { bottom: bottom + 88, backgroundColor: c.ink }]}
      >
        <Text accessibilityRole="alert" style={[s.text, { color: c.bg }]}>
          {t.text}
        </Text>
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => (set(null), action.onPress())}
          style={({ pressed }) => pressed && { opacity: 0.7 }}
        >
          <Text style={[s.text, s.action, { color: c.bg }]}>{action.label}</Text>
        </Pressable>
      </Animated.View>
    )
  }
  return (
    // Springs up from the bottom edge; the next toast replaces it (a new key), the last one fades.
    <Animated.Text
      key={t.id}
      entering={SlideInDown.springify().damping(18).stiffness(220)}
      exiting={FadeOut.duration(160)}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[s.toast, { bottom: bottom + 88, backgroundColor: c.ink, color: c.bg }]}
    >
      {t.text}
    </Animated.Text>
  )
}

const s = StyleSheet.create({
  toast: {
    position: "absolute",
    alignSelf: "center",
    maxWidth: "90%",
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 14,
    fontWeight: "500",
    overflow: "hidden",
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  text: { fontSize: 14, fontWeight: "500", flexShrink: 1 },
  action: { fontWeight: "700", textDecorationLine: "underline" },
})
