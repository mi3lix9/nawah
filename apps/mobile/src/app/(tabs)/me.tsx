import { customOf, presenceOf } from "@nawah/client"
import { dotLabel } from "@nawah/ui/names"
import { router } from "expo-router"
import { Fragment } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useAccounts } from "../../accounts/provider.tsx"
import { useSessionState } from "../../bridge/provider.tsx"
import { Icon } from "../../components/ui.tsx"
import { MemberAvatar } from "../../features/photo/photo.tsx"
import { pageHref, SECTIONS } from "../../features/settings/sections.ts"
import { Divider, Group, Page, Row } from "../../features/settings/ui.tsx"
import { t } from "../../i18n/index.ts"
import { useColors } from "../../theme.ts"

/** Settings (the web's settings): accounts, a profile card, then sections that open pages. */
export default function SettingsTab() {
  const c = useColors()
  const top = useSafeAreaInsets().top
  const { store } = useSessionState()
  const accounts = useAccounts()
  const account = accounts.active
  const me = store.me
  const presence = me ? presenceOf(store, me) : "offline"
  const custom = me ? customOf(store, me) : null
  return (
    <Page top={top}>
      <Text accessibilityRole="header" style={[s.h1, { color: c.ink }]}>
        {t("tabs.settings")}
      </Text>
      {account ? (
        <Group>
          <Row
            label={t("me.accounts")}
            value={accounts.label(account)}
            accessibilityLabel={t("me.accountsLabel", { name: accounts.label(account) })}
            onPress={() => router.push("/accounts")}
          />
        </Group>
      ) : null}
      <Group>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("mySettings.profile")}
          onPress={() => router.push(pageHref("profile"))}
          style={({ pressed }) => [s.profile, pressed && { backgroundColor: c.hover }]}
        >
          {me ? (
            <MemberAvatar
              member={me.person}
              name={me.person.displayName}
              color={me.person.avatarColor}
              size={60}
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
                {`@${me.person.handle} · ${dotLabel(presence)}`}
                {custom ? ` · ${`${custom.emoji ?? ""} ${custom.text ?? ""}`.trim()}` : ""}
              </Text>
            ) : null}
          </View>
          <Icon name="chevronRight" size={14} color={c.muted} />
        </Pressable>
      </Group>
      {SECTIONS.map((section) => (
        <Group key={section.title} title={t(section.title)}>
          {section.rows.map((r, i) => (
            <Fragment key={r.page}>
              {i > 0 ? <Divider /> : null}
              <Row icon={r.icon} label={t(r.label)} onPress={() => router.push(pageHref(r.page))} />
            </Fragment>
          ))}
        </Group>
      ))}
    </Page>
  )
}

const s = StyleSheet.create({
  h1: { fontSize: 30, fontWeight: "700", marginStart: 4 },
  profile: { flexDirection: "row", alignItems: "center", gap: 14, padding: 16 },
  blank: { width: 60, height: 60, borderRadius: 30 },
  flex: { flex: 1, minWidth: 0 },
  name: { fontSize: 19, fontWeight: "600" },
  sub: { fontSize: 14, marginTop: 2 },
})
