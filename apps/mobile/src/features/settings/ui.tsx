// Grouped-list pieces for Settings, as the web's (`apps/web/src/features/settings/list.ts`): a small heading over a
// bordered card of rows, each with a soft icon tile.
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
      style={{ backgroundColor: c.bg }}
      contentContainerStyle={[s.page, { paddingTop: top + 16 }]}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
    >
      <View style={s.column}>{children}</View>
    </ScrollView>
  )
}

/** A titled group of rows on a card; `note` is the small print under it. */
export const Group = ({
  title,
  note,
  bare,
  children,
}: {
  title?: string
  note?: string
  /** No card: the children stand on the page (the theme grid, a segmented control). */
  bare?: boolean
  children: ReactNode
}) => {
  const c = useColors()
  return (
    <View accessibilityLabel={title}>
      {title ? (
        <Text accessibilityRole="header" numberOfLines={1} style={[s.title, { color: c.muted }]}>
          {title}
        </Text>
      ) : null}
      {bare ? children : <View style={[s.card, { backgroundColor: c.bg, borderColor: c.rule }]}>{children}</View>}
      {note ? <Text style={[s.note, { color: c.muted }]}>{note}</Text> : null}
    </View>
  )
}

/** Padding inside a Group for anything that isn't a Row. */
export const Inset = ({ children }: { children: ReactNode }) => <View style={s.inset}>{children}</View>

/** The rule between rows: the card's full width, as the web's `border-b`. */
export const Divider = () => {
  const c = useColors()
  return <View style={[s.divider, { backgroundColor: c.rule }]} />
}

type IconName = Parameters<typeof Icon>[0]["name"]

/** The web's lead tile: soft (`--surface-2`, or the row's tone at 12%), or a white icon on `color` (`Tile`). */
export const Tile = (p: { icon: IconName; color?: string; tone?: "accent" | "danger"; size?: number }) => {
  const c = useColors()
  const size = p.size ?? 28
  const bg = p.color ?? (p.tone === "danger" ? c.dangerSoft : p.tone === "accent" ? c.accentSoft : c.surface2)
  const ink = p.color ? "#ffffff" : p.tone === "danger" ? c.danger : p.tone === "accent" ? c.accent : c.ink
  return (
    <View style={[s.tile, { width: size, height: size, backgroundColor: bg }]}>
      <Icon name={p.icon} size={p.color ? Math.round(size * 0.57) : 16} color={ink} />
    </View>
  )
}

/** One tappable row: an icon tile, a label (and a line under it), a value, and a chevron when it opens a page. */
export const Row = (p: {
  label: string
  onPress: () => void
  icon?: Parameters<typeof Icon>[0]["name"]
  /** A white icon on this color (Telegram's settings tiles) instead of the soft tile. */
  tile?: string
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
      {p.icon && p.tile ? (
        <Tile icon={p.icon} color={p.tile} />
      ) : p.icon ? (
        <Tile icon={p.icon} tone={p.danger ? "danger" : p.accent ? "accent" : undefined} />
      ) : null}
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
      {p.chevron === false || p.danger ? null : <Icon name="chevronRight" size={16} color={c.muted} />}
    </Pressable>
  )
}

/** A row with a switch; the whole row toggles it, with a tick. */
export const Toggle = (p: {
  label: string
  value: boolean
  onChange: (v: boolean) => void
  icon?: Parameters<typeof Icon>[0]["name"]
  tile?: string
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
      {p.icon ? <Tile icon={p.icon} {...(p.tile ? { color: p.tile } : {})} /> : null}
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
  // Web: max-w-3xl, px-4, gap-6.
  page: { paddingHorizontal: 16, paddingBottom: 40 },
  column: { gap: 24, width: "100%", maxWidth: 768, alignSelf: "center" },
  title: { fontSize: 13, lineHeight: 18, fontWeight: "500", paddingHorizontal: 4, paddingBottom: 8 },
  // rounded-xl border bg shadow-xs
  card: {
    borderRadius: radius + 4,
    borderWidth: 1,
    overflow: "hidden",
    boxShadow: "0 1px 2px rgba(0,0,0,0.05)",
  },
  note: { fontSize: 12, lineHeight: 20, paddingHorizontal: 4, paddingTop: 8 },
  inset: { padding: 16, gap: 12 },
  divider: { height: StyleSheet.hairlineWidth },
  flex: { flex: 1, minWidth: 0 },
  // min-h-12 gap-3 px-3.5 py-2.5 text-sm, label font-medium, sub text-xs
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  tile: { borderRadius: 10, alignItems: "center", justifyContent: "center" },
  label: { fontSize: 14, lineHeight: 20, fontWeight: "500" },
  sub: { fontSize: 12, lineHeight: 16 },
  value: { fontSize: 14, maxWidth: "45%" },
})
