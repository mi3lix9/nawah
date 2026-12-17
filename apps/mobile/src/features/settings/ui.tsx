// Grouped-list pieces for Settings, the iOS Settings / Android preferences shape.
import type { ReactNode } from "react"
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import { Icon } from "../../components/ui.tsx"
import { radius, useColors } from "../../theme.ts"

/** A settings page: scrolls, keeps taps while the keyboard is up. */
export const Page = ({ children, top = 0 }: { children: ReactNode; top?: number }) => {
  const c = useColors()
  return (
    <ScrollView
      style={{ backgroundColor: c.surface }}
      contentContainerStyle={[s.page, { paddingTop: top + 16 }]}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
    >
      {children}
    </ScrollView>
  )
}

/** A titled group of rows on a card; `note` is the small print under it. */
export const Group = ({ title, note, children }: { title?: string; note?: string; children: ReactNode }) => {
  const c = useColors()
  return (
    <View accessibilityLabel={title}>
      {title ? (
        <Text accessibilityRole="header" style={[s.title, { color: c.muted }]}>
          {title.toUpperCase()}
        </Text>
      ) : null}
      <View style={[s.card, { backgroundColor: c.bg, borderColor: c.rule }]}>{children}</View>
      {note ? <Text style={[s.note, { color: c.muted }]}>{note}</Text> : null}
    </View>
  )
}

/** Padding inside a Group for anything that isn't a Row. */
export const Inset = ({ children }: { children: ReactNode }) => <View style={s.inset}>{children}</View>

export const Divider = () => {
  const c = useColors()
  return <View style={[s.divider, { backgroundColor: c.rule }]} />
}

/** One tappable row: an icon tile, a label, an optional value, and a chevron when it opens a page. */
export const Row = (p: {
  label: string
  onPress: () => void
  icon?: Parameters<typeof Icon>[0]["name"]
  value?: string
  danger?: boolean
  chevron?: boolean
  accessibilityLabel?: string
}) => {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={p.accessibilityLabel}
      onPress={p.onPress}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: c.hover }]}
    >
      {p.icon ? (
        <View style={[s.tile, { backgroundColor: c.accentSoft }]}>
          <Icon name={p.icon} size={17} color={c.accent} />
        </View>
      ) : null}
      <Text numberOfLines={1} style={[s.label, { color: p.danger ? c.danger : c.ink }]}>
        {p.label}
      </Text>
      {p.value ? (
        <Text numberOfLines={1} style={[s.value, { color: c.muted }]}>
          {p.value}
        </Text>
      ) : null}
      {p.chevron === false ? null : <Icon name="chevronRight" size={14} color={c.muted} />}
    </Pressable>
  )
}

const s = StyleSheet.create({
  page: { gap: 24, paddingHorizontal: 16, paddingBottom: 40 },
  title: { fontSize: 12, fontWeight: "600", letterSpacing: 0.6, marginStart: 16, marginBottom: 6 },
  card: { borderRadius: radius + 4, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  note: { fontSize: 12, marginHorizontal: 16, marginTop: 6 },
  inset: { padding: 16, gap: 12 },
  divider: { height: StyleSheet.hairlineWidth, marginStart: 16 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 50, paddingHorizontal: 16 },
  tile: { width: 30, height: 30, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  label: { flex: 1, fontSize: 16 },
  value: { fontSize: 15, maxWidth: "45%" },
})
