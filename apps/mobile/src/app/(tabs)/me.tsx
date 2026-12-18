import { customOf, presenceOf } from "@nawah/client"
import { dotLabel } from "@nawah/ui/names"
import { router } from "expo-router"
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useAccounts } from "../../accounts/provider.tsx"
import { useSessionState } from "../../bridge/provider.tsx"
import { Icon } from "../../components/ui.tsx"
import { MemberAvatar } from "../../features/photo/photo.tsx"
import { pageHref, SECTIONS, type SettingsIcon } from "../../features/settings/sections.ts"
import { Tile } from "../../features/settings/ui.tsx"
import { t } from "../../i18n/index.ts"
import { radius, useColors } from "../../theme.ts"

/** Settings (the web's settings): a profile card, then sections that open pages; Accounts closes Account. */
export default function SettingsTab() {
  const c = useColors()
  const top = useSafeAreaInsets().top
  const { store } = useSessionState()
  const accounts = useAccounts()
  const account = accounts.active
  const me = store.me
  const presence = me ? presenceOf(store, me) : "offline"
  const custom = me ? customOf(store, me) : null
  const status = custom ? `${custom.emoji ?? ""} ${custom.text ?? ""}`.trim() : null
  const nav = (p: {
    key: string
    icon: SettingsIcon
    color: string
    label: string
    value?: string
    a11y?: string
    go: () => void
  }) => (
    <Pressable
      key={p.key}
      accessibilityRole="link"
      accessibilityLabel={p.a11y}
      onPress={p.go}
      style={({ pressed }) => [s.nav, pressed && { backgroundColor: c.hover }]}
    >
      <Tile icon={p.icon} color={p.color} size={26} />
      <Text numberOfLines={1} style={[s.navLabel, { color: c.ink }]}>
        {p.label}
      </Text>
      {p.value ? (
        <Text numberOfLines={1} style={[s.value, { color: c.muted }]}>
          {p.value}
        </Text>
      ) : null}
      <Icon name="chevronRight" size={16} color={c.muted} />
    </Pressable>
  )
  // The web's SectionList (`apps/web/src/features/settings/view.ts`): title, the profile card, then sections of rows.
  return (
    <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={[s.page, { paddingTop: top + 20 }]}>
      <Text accessibilityRole="header" style={[s.h1, { color: c.ink }]}>
        {t("tabs.settings")}
      </Text>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={t("mySettings.profile")}
        onPress={() => router.push(pageHref("profile"))}
        style={({ pressed }) => [s.card, { backgroundColor: pressed ? c.hover : c.bg, borderColor: c.rule }]}
      >
        {me ? (
          <MemberAvatar
            member={me.person}
            name={me.person.displayName}
            color={me.person.avatarColor}
            size={44}
            dot={presence}
          />
        ) : (
          <View style={[s.blank, { backgroundColor: c.surface2 }]} />
        )}
        <View style={s.flex}>
          <Text numberOfLines={1} style={[s.name, { color: c.ink }]}>
            {me?.person.displayName ?? t("common.loading")}
          </Text>
          {me ? (
            <Text numberOfLines={1} style={[s.sub, { color: c.muted }]}>
              <Text style={s.ltr}>{`@${me.person.handle}`}</Text>
              {` · ${[dotLabel(presence), status].filter(Boolean).join(" · ")}`}
            </Text>
          ) : null}
        </View>
        <Icon name="chevronRight" size={16} color={c.muted} />
      </Pressable>
      {SECTIONS.map((section) => (
        <View key={section.title} accessibilityLabel={t(section.title)}>
          <Text accessibilityRole="header" style={[s.section, { color: c.muted }]}>
            {t(section.title)}
          </Text>
          <View style={s.rows}>
            {section.rows.map((r) =>
              nav({
                key: r.page,
                icon: r.icon,
                color: r.color,
                label: t(r.label),
                go: () => router.push(pageHref(r.page)),
              }),
            )}
            {section.title === "mySettings.account" && account
              ? nav({
                  key: "accounts",
                  icon: "users",
                  color: "#0ea5e9",
                  label: t("me.accounts"),
                  value: accounts.label(account),
                  a11y: t("me.accountsLabel", { name: accounts.label(account) }),
                  go: () => router.push("/accounts"),
                })
              : null}
          </View>
        </View>
      ))}
    </ScrollView>
  )
}

// Web: flex-col gap-5 px-3 pt-5; the card p-3 gap-3 rounded-xl; rows h-10 gap-3 rounded-lg px-2 text-sm.
const s = StyleSheet.create({
  page: { gap: 20, paddingHorizontal: 12, paddingBottom: 32, width: "100%", maxWidth: 680, alignSelf: "center" },
  h1: { paddingHorizontal: 8, fontSize: 20, lineHeight: 28, fontWeight: "600", letterSpacing: -0.5 },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: radius + 4,
    borderWidth: 1,
    boxShadow: "0 1px 2px rgba(0,0,0,0.05)",
  },
  blank: { width: 44, height: 44, borderRadius: 22 },
  flex: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, lineHeight: 22, fontWeight: "600" },
  sub: { fontSize: 12, lineHeight: 16 },
  ltr: { writingDirection: "ltr" },
  section: { paddingHorizontal: 8, paddingBottom: 4, fontSize: 12, lineHeight: 16, fontWeight: "500" },
  rows: { gap: 2 },
  nav: { flexDirection: "row", alignItems: "center", gap: 12, height: 40, borderRadius: radius, paddingHorizontal: 8 },
  navLabel: { flex: 1, minWidth: 0, fontSize: 14, lineHeight: 20 },
  value: { fontSize: 14, maxWidth: "45%" },
})
