// Rows for Contacts, Privacy and Blocked people (web apps/web/src/features/privacy/view.ts), in the settings card.
import { presenceOf, shownName, statusWords } from "@nawah/client"
import type { PersonWithStatus } from "@nawah/contracts"
import { router } from "expo-router"
import type { ReactNode } from "react"
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native"
import { useSessionState } from "../../bridge/provider.tsx"
import { Icon } from "../../components/ui.tsx"
import { useColors } from "../../theme.ts"
import { MemberAvatar } from "../photo/photo.tsx"

type IconName = Parameters<typeof Icon>[0]["name"]

export const personHref = (id: string) => `/person/${id}` as const

/** A person: the avatar and name open their profile; `trailing` sits beside, never inside, that button. */
export const PersonRow = ({ p, sub, trailing }: { p: PersonWithStatus; sub?: string; trailing?: ReactNode }) => {
  const c = useColors()
  const { store } = useSessionState()
  const name = shownName(p.person)
  return (
    <View style={s.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={name}
        onPress={() => router.push(personHref(p.person.id))}
        android_ripple={{ color: c.hover }}
        style={({ pressed }) => [s.main, pressed && Platform.OS === "ios" && { backgroundColor: c.hover }]}
      >
        <MemberAvatar
          member={p.person}
          name={p.person.displayName}
          color={p.person.avatarColor}
          size={36}
          dot={presenceOf(store, p)}
        />
        <View style={s.flex}>
          <Text numberOfLines={1} style={[s.name, { color: c.ink }]}>
            {name}
          </Text>
          <Text numberOfLines={1} style={[s.sub, { color: c.muted }]}>
            {sub ?? statusWords(store, p, Date.now())}
          </Text>
        </View>
      </Pressable>
      {trailing ? <View style={s.trailing}>{trailing}</View> : null}
    </View>
  )
}

/** A small icon button beside a row (Rename, Remove). */
export const IconAction = (p: { icon: IconName; label: string; onPress: () => void; danger?: boolean }) => {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={p.label}
      hitSlop={6}
      onPress={p.onPress}
      style={({ pressed }) => [s.icon, pressed && { backgroundColor: c.surface2 }]}
    >
      <Icon name={p.icon} size={18} color={p.danger ? c.danger : c.muted} />
    </Pressable>
  )
}

/** A small outlined button beside a row (Unblock). */
export const SmallButton = (p: { label: string; a11y?: string; onPress: () => void }) => {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={p.a11y ?? p.label}
      onPress={p.onPress}
      style={({ pressed }) => [s.small, { borderColor: c.ruleStrong }, pressed && { backgroundColor: c.hover }]}
    >
      <Text style={[s.smallText, { color: c.ink }]}>{p.label}</Text>
    </Pressable>
  )
}

/** The app's search pill. */
export const SearchPill = (p: { label: string; value: string; onChange: (v: string) => void; autoFocus?: boolean }) => {
  const c = useColors()
  return (
    <View style={[s.search, { backgroundColor: c.surface2 }]}>
      <Icon name="search" size={16} color={c.muted} />
      <TextInput
        accessibilityLabel={p.label}
        placeholder={p.label}
        placeholderTextColor={c.muted}
        value={p.value}
        onChangeText={p.onChange}
        autoCorrect={false}
        autoCapitalize="none"
        autoFocus={p.autoFocus === true}
        style={[s.input, { color: c.ink }]}
      />
    </View>
  )
}

/** The empty line inside a card. */
export const Empty = ({ title, sub }: { title: string; sub?: string }) => {
  const c = useColors()
  return (
    <View accessibilityRole="text" style={s.empty}>
      <Text style={[s.emptyTitle, { color: c.ink }]}>{title}</Text>
      {sub ? <Text style={[s.sub, { color: c.muted, textAlign: "center" }]}>{sub}</Text> : null}
    </View>
  )
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", paddingEnd: 8 },
  main: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingStart: 14 },
  flex: { flex: 1, minWidth: 0 },
  name: { fontSize: 14, lineHeight: 20, fontWeight: "500" },
  sub: { fontSize: 12, lineHeight: 16 },
  trailing: { flexDirection: "row", alignItems: "center", gap: 2 },
  icon: { width: 36, height: 36, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  small: { height: 32, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, justifyContent: "center" },
  smallText: { fontSize: 14, fontWeight: "500" },
  search: { flexDirection: "row", alignItems: "center", gap: 8, height: 40, borderRadius: 999, paddingHorizontal: 14 },
  input: { flex: 1, fontSize: 15, paddingVertical: 0 },
  empty: { alignItems: "center", paddingVertical: 28, paddingHorizontal: 16, gap: 4 },
  emptyTitle: { fontSize: 14, fontWeight: "500" },
})
