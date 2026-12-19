// A drawn confirm dialog (shadcn's AlertDialog), the same on iOS and Android: a card over a dimmed page, Cancel and
// the action. Used where the web asks first (Block, Unblock, Remove contact).
import { useSyncExternalStore } from "react"
import { Modal, Pressable, StyleSheet, Text, View } from "react-native"
import Animated, { FadeIn, ZoomIn } from "react-native-reanimated"
import { t } from "../i18n/index.ts"
import { radius, useColors } from "../theme.ts"
import { tick } from "./feel.ts"

interface Ask {
  readonly title: string
  readonly body: string
  readonly action: string
  readonly danger?: boolean
  readonly onConfirm: () => void
}

let current: Ask | null = null
const listeners = new Set<() => void>()
const set = (next: Ask | null) => ((current = next), listeners.forEach((l) => l()))

/** Asks first; `onConfirm` runs only after the action is pressed. */
export const confirm = (ask: Ask) => set(ask)

/** Mount once near the root. */
export const ConfirmHost = () => {
  const c = useColors()
  const ask = useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => current,
  )
  const close = () => set(null)
  return (
    <Modal transparent visible={ask !== null} animationType="none" onRequestClose={close} statusBarTranslucent>
      {ask ? (
        <Animated.View entering={FadeIn.duration(120)} style={s.backdrop}>
          <Pressable accessibilityLabel={t("common.cancel")} style={StyleSheet.absoluteFill} onPress={close} />
          <Animated.View
            entering={ZoomIn.duration(140)}
            accessibilityViewIsModal
            accessibilityRole="alert"
            style={[s.card, { backgroundColor: c.bg, borderColor: c.rule }]}
          >
            <Text accessibilityRole="header" style={[s.title, { color: c.ink }]}>
              {ask.title}
            </Text>
            <Text style={[s.body, { color: c.ink2 }]}>{ask.body}</Text>
            <View style={s.buttons}>
              <Pressable
                accessibilityRole="button"
                onPress={close}
                style={({ pressed }) => [s.button, pressed && { backgroundColor: c.hover }]}
              >
                <Text style={[s.label, { color: c.ink }]}>{t("common.cancel")}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  tick()
                  close()
                  ask.onConfirm()
                }}
                style={({ pressed }) => [
                  s.button,
                  { borderColor: c.rule, borderWidth: 1 },
                  pressed && { backgroundColor: ask.danger === false ? c.hover : c.dangerSoft },
                ]}
              >
                <Text style={[s.label, { color: ask.danger === false ? c.accent : c.danger }]}>{ask.action}</Text>
              </Pressable>
            </View>
          </Animated.View>
        </Animated.View>
      ) : null}
    </Modal>
  )
}

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  card: { width: "100%", maxWidth: 420, borderRadius: radius + 4, borderWidth: 1, padding: 20, gap: 12 },
  title: { fontSize: 17, fontWeight: "600" },
  body: { fontSize: 14, lineHeight: 20 },
  buttons: { flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 4 },
  button: { height: 36, borderRadius: radius, paddingHorizontal: 16, justifyContent: "center" },
  label: { fontSize: 14, fontWeight: "500" },
})
