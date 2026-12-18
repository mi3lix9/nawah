import { customOf, presenceOf } from "@nawah/client"
import { dotLabel } from "@nawah/ui/names"
import { router } from "expo-router"
import { Fragment } from "react"
import { Platform, Pressable, StyleSheet, Text, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useAccounts } from "../../accounts/provider.tsx"
import { useSessionState } from "../../bridge/provider.tsx"
import { Icon } from "../../components/ui.tsx"
import { MemberAvatar } from "../../features/photo/photo.tsx"
import { pageHref, SECTIONS } from "../../features/settings/sections.ts"
import { Divider, Group, Page, Row } from "../../features/settings/ui.tsx"
import { t } from "../../i18n/index.ts"
import { useColors } from "../../theme.ts"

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
  return (
    <Page top={top}>
      <Text accessibilityRole="header" style={[s.h1, { color: c.ink }]}>
        {t("tabs.settings")}
      </Text>
      {/* Telegram's profile card: the photo, name and handle open Profile; the status line opens Status. */}
      <View style={[s.card, { backgroundColor: c.bg, borderColor: c.rule }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("mySettings.profile")}
          onPress={() => router.push(pageHref("profile"))}
          android_ripple={{ color: c.hover }}
          style={({ pressed }) => [s.profile, pressed && Platform.OS === "ios" && { backgroundColor: c.hover }]}
        >
          {me ? (
            <MemberAvatar
              member={me.person}
              name={me.person.displayName}
              color={me.person.avatarColor}
              size={64}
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
                {` · ${dotLabel(presence)}`}
              </Text>
            ) : null}
          </View>
          <Icon name="chevronRight" size={14} color={c.muted} />
        </Pressable>
        {me ? (
          <>
            <Divider inset={false} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("me.status")}
              onPress={() => router.push(pageHref("status"))}
              android_ripple={{ color: c.hover }}
              style={({ pressed }) => [s.status, pressed && Platform.OS === "ios" && { backgroundColor: c.hover }]}
            >
              <Icon name="smile" size={18} color={status ? c.ink2 : c.accent} />
              <Text numberOfLines={1} style={[s.statusText, { color: status ? c.ink : c.accent }]}>
                {status ?? t("me.setStatus")}
              </Text>
            </Pressable>
          </>
        ) : null}
      </View>
      {SECTIONS.map((section) => {
        const last = section.title === "mySettings.account"
        return (
          <Group key={section.title} title={t(section.title)}>
            {section.rows.map((r, i) => (
              <Fragment key={r.page}>
                {i > 0 ? <Divider /> : null}
                <Row icon={r.icon} label={t(r.label)} onPress={() => router.push(pageHref(r.page))} />
              </Fragment>
            ))}
            {last && account ? (
              <>
                <Divider />
                <Row
                  icon="users"
                  label={t("me.accounts")}
                  value={accounts.label(account)}
                  accessibilityLabel={t("me.accountsLabel", { name: accounts.label(account) })}
                  onPress={() => router.push("/accounts")}
                />
              </>
            ) : null}
          </Group>
        )
      })}
    </Page>
  )
}

const s = StyleSheet.create({
  h1: { fontSize: 32, fontWeight: "700", marginStart: 4, marginBottom: -8 },
  card: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  profile: { flexDirection: "row", alignItems: "center", gap: 14, padding: 16 },
  blank: { width: 64, height: 64, borderRadius: 32 },
  flex: { flex: 1, minWidth: 0 },
  name: { fontSize: 20, fontWeight: "600" },
  sub: { fontSize: 14, marginTop: 2 },
  ltr: { writingDirection: "ltr" },
  status: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, minHeight: 46 },
  statusText: { flex: 1, fontSize: 15 },
})
