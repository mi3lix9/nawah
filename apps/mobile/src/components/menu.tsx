// A drawn action menu (shadcn's DropdownMenu as a bottom card), the same on iOS and Android: a dimmed page, a card
// with a title and rows, Cancel closes. For pickers (Add role, Ban, who sees a private room) instead of native sheets.
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import Animated, { FadeIn, SlideInDown } from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { t } from "../i18n/index.ts"
import { radius, useColors } from "../theme.ts"
import { tick } from "./feel.ts"
import { Icon } from "./ui.tsx"

export interface MenuItem {
  readonly key: string
  readonly label: string
  readonly icon?: Parameters<typeof Icon>[0]["name"]
  readonly danger?: boolean
  /** A small muted heading above this row, starting a group ("Roles", "Members"). */
  readonly heading?: string
}

export const Menu = (p: {
  open: boolean
  onClose: () => void
  title: string
  items: ReadonlyArray<MenuItem>
  onPick: (key: string) => void
}) => {
  const c = useColors()
  const bottom = useSafeAreaInsets().bottom
  return (
    <Modal transparent visible={p.open} animationType="none" onRequestClose={p.onClose} statusBarTranslucent>
      {p.open ? (
        <Animated.View entering={FadeIn.duration(120)} style={s.backdrop}>
          <Pressable accessibilityLabel={t("common.cancel")} style={StyleSheet.absoluteFill} onPress={p.onClose} />
          <Animated.View
            entering={SlideInDown.duration(180)}
            accessibilityViewIsModal
            accessibilityRole="menu"
            accessibilityLabel={p.title}
            style={[s.card, { backgroundColor: c.bg, borderColor: c.rule, marginBottom: bottom + 8 }]}
          >
            <Text accessibilityRole="header" numberOfLines={1} style={[s.title, { color: c.muted }]}>
              {p.title}
            </Text>
            <ScrollView style={s.list}>
              {p.items.map((x) => (
                <View key={x.key}>
                  {x.heading ? <Text style={[s.heading, { color: c.muted }]}>{x.heading}</Text> : null}
                  <Pressable
                    accessibilityRole="menuitem"
                    onPress={() => (tick(), p.onClose(), p.onPick(x.key))}
                    style={({ pressed }) => [s.row, pressed && { backgroundColor: c.hover }]}
                  >
                    {x.icon ? <Icon name={x.icon} size={16} color={x.danger ? c.danger : c.muted} /> : null}
                    <Text numberOfLines={1} style={[s.label, { color: x.danger ? c.danger : c.ink }]}>
                      {x.label}
                    </Text>
                  </Pressable>
                </View>
              ))}
            </ScrollView>
            <Pressable
              accessibilityRole="button"
              onPress={p.onClose}
              style={({ pressed }) => [s.cancel, { borderTopColor: c.rule }, pressed && { backgroundColor: c.hover }]}
            >
              <Text style={[s.label, { color: c.ink }]}>{t("common.cancel")}</Text>
            </Pressable>
          </Animated.View>
        </Animated.View>
      ) : null}
    </Modal>
  )
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end", paddingHorizontal: 8 },
  card: { width: "100%", maxWidth: 520, alignSelf: "center", borderRadius: radius + 6, borderWidth: 1, paddingTop: 8 },
  title: { fontSize: 13, fontWeight: "500", paddingHorizontal: 16, paddingVertical: 8 },
  list: { maxHeight: 420, paddingHorizontal: 6 },
  heading: { fontSize: 12, fontWeight: "500", paddingHorizontal: 10, paddingTop: 8, paddingBottom: 4 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 46,
    paddingHorizontal: 10,
    borderRadius: radius,
  },
  label: { flexShrink: 1, fontSize: 15, fontWeight: "500" },
  cancel: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 50,
    marginTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomLeftRadius: radius + 6,
    borderBottomRightRadius: radius + 6,
  },
})
