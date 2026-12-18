// Grouped-list pieces for Settings: iOS's inset grouped list and Android's Material 3 list, in the theme's colors.
import type { ReactNode } from "react"
import { Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native"
import { tick } from "../../components/feel.ts"
import { Icon } from "../../components/ui.tsx"
import { radius, useColors } from "../../theme.ts"

/** A settings page: scrolls, keeps taps while the keyboard is up, never wider than a reading column. */
export const Page = ({ children, top = 0 }: { children: ReactNode; top?: number }) => {
  const c = useColors()
  return (
    <ScrollView
      style={{ backgroundColor: c.surface }}
      contentContainerStyle={[s.page, { paddingTop: top + 16 }]}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
    >
      <View style={s.column}>{children}</View>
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
          {Platform.OS === "ios" ? title.toUpperCase() : title}
        </Text>
      ) : null}
      <View style={[s.card, { backgroundColor: c.bg, borderColor: c.rule }]}>{children}</View>
      {note ? <Text style={[s.note, { color: c.muted }]}>{note}</Text> : null}
    </View>
  )
}

/** Padding inside a Group for anything that isn't a Row. */
export const Inset = ({ children }: { children: ReactNode }) => <View style={s.inset}>{children}</View>

/** A hairline between rows, starting after the icon tile like iOS's. */
export const Divider = ({ inset = true }: { inset?: boolean }) => {
  const c = useColors()
  return <View style={[s.divider, { backgroundColor: c.rule, marginStart: inset ? 58 : 16 }]} />
}

/** The icon tile: the accent, filled, as iOS Settings and Telegram draw theirs. */
const Tile = ({ icon, danger }: { icon: Parameters<typeof Icon>[0]["name"]; danger?: boolean | undefined }) => {
  const c = useColors()
  return (
    <View style={[s.tile, { backgroundColor: danger ? c.dangerSoft : c.accent }]}>
      <Icon name={icon} size={16} color={danger ? c.danger : c.accentInk} />
    </View>
  )
}

/** One tappable row: an icon tile, a label (and a line under it), a value, and a chevron when it opens a page. */
export const Row = (p: {
  label: string
  onPress: () => void
  icon?: Parameters<typeof Icon>[0]["name"]
  sub?: string
  value?: string
  danger?: boolean
  accent?: boolean
  chevron?: boolean
  accessibilityLabel?: string
}) => {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={p.accessibilityLabel}
      onPress={p.onPress}
      android_ripple={{ color: c.hover }}
      style={({ pressed }) => [s.row, pressed && Platform.OS === "ios" && { backgroundColor: c.hover }]}
    >
      {p.icon ? <Tile icon={p.icon} danger={p.danger} /> : null}
      <View style={s.flex}>
        <Text numberOfLines={1} style={[s.label, { color: p.danger ? c.danger : p.accent ? c.accent : c.ink }]}>
          {p.label}
        </Text>
        {p.sub ? (
          <Text numberOfLines={2} style={[s.sub, { color: c.muted }]}>
            {p.sub}
          </Text>
        ) : null}
      </View>
      {p.value ? (
        <Text numberOfLines={1} style={[s.value, { color: c.muted }]}>
          {p.value}
        </Text>
      ) : null}
      {p.chevron === false || p.danger ? null : <Icon name="chevronRight" size={14} color={c.muted} />}
    </Pressable>
  )
}

/** A row with a switch; the whole row toggles it, with a tick. */
export const Toggle = (p: {
  label: string
  value: boolean
  onChange: (v: boolean) => void
  icon?: Parameters<typeof Icon>[0]["name"]
}) => {
  const c = useColors()
  const flip = (v: boolean) => (tick(), p.onChange(v))
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: p.value }}
      accessibilityLabel={p.label}
      onPress={() => flip(!p.value)}
      android_ripple={{ color: c.hover }}
      style={s.row}
    >
      {p.icon ? <Tile icon={p.icon} /> : null}
      <Text numberOfLines={1} style={[s.label, s.flex, { color: c.ink }]}>
        {p.label}
      </Text>
      <Switch
        importantForAccessibility="no"
        value={p.value}
        onValueChange={flip}
        trackColor={{ true: c.accent, false: c.ruleStrong }}
        thumbColor={Platform.OS === "android" ? (p.value ? c.accentInk : c.bg) : undefined}
        ios_backgroundColor={c.ruleStrong}
      />
    </Pressable>
  )
}

const s = StyleSheet.create({
  page: { paddingHorizontal: 16, paddingBottom: 40 },
  column: { gap: 24, width: "100%", maxWidth: 680, alignSelf: "center" },
  title: { fontSize: 12, fontWeight: "600", letterSpacing: 0.4, marginStart: 16, marginBottom: 6 },
  card: { borderRadius: radius + 4, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  note: { fontSize: 12, marginHorizontal: 16, marginTop: 6 },
  inset: { padding: 16, gap: 12 },
  divider: { height: StyleSheet.hairlineWidth },
  flex: { flex: 1, minWidth: 0 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 50,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  tile: { width: 30, height: 30, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  label: { fontSize: 16 },
  sub: { fontSize: 13, marginTop: 1 },
  value: { fontSize: 15, maxWidth: "45%" },
})
