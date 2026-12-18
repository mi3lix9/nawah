import { router } from "expo-router"
import { Platform, Pressable, StyleSheet, Text, View } from "react-native"
import Animated, { FadeIn, FadeOut, LinearTransition } from "react-native-reanimated"
import { useAccounts } from "../accounts/provider.tsx"
import { confirmDestructive, tick } from "../components/feel.ts"
import { Avatar, Icon } from "../components/ui.tsx"
import { Divider, Group, Page, Row } from "../features/settings/ui.tsx"
import { t } from "../i18n/index.ts"
import { useColors } from "../theme.ts"

/** Slack's workspace switcher in a settings list: every signed-in account, on any server; the current one checked. */
export default function Accounts() {
  const c = useColors()
  const { state, label, switchTo, signOut } = useAccounts()
  const accounts = state?.accounts ?? []
  return (
    <Page>
      <Group title={t("title.accounts")}>
        {accounts.map((a, i) => {
          const active = a.id === state?.activeId
          return (
            <Animated.View key={a.id} entering={FadeIn} exiting={FadeOut} layout={LinearTransition}>
              {i > 0 ? <Divider inset={false} /> : null}
              <View style={s.row}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityHint={active ? t("accounts.current") : undefined}
                  onPress={() => (active ? router.back() : (tick(), void switchTo(a.id).then(() => router.back())))}
                  android_ripple={{ color: c.hover }}
                  style={({ pressed }) => [s.main, pressed && Platform.OS === "ios" && { backgroundColor: c.hover }]}
                >
                  <Avatar name={a.person.displayName} color={a.person.avatarColor} size={40} />
                  <View style={s.flex}>
                    <Text numberOfLines={1} style={[s.label, { color: c.ink }]}>
                      {a.person.displayName}
                    </Text>
                    <Text numberOfLines={1} style={[s.sub, { color: c.muted }]}>
                      {label(a)}
                    </Text>
                  </View>
                  {active ? <Icon name="check" size={18} color={c.accent} /> : null}
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${t("common.signOut")}: ${label(a)}`}
                  hitSlop={6}
                  onPress={() =>
                    confirmDestructive({
                      title: t("accounts.signOutTitle", { account: label(a) }),
                      action: t("common.signOut"),
                      onConfirm: () => void signOut(a.id),
                    })
                  }
                  style={({ pressed }) => [s.out, pressed && { backgroundColor: c.dangerSoft }]}
                >
                  <Icon name="logout" size={18} color={c.danger} />
                </Pressable>
              </View>
            </Animated.View>
          )
        })}
      </Group>
      <Group>
        <Row icon="plus" accent chevron={false} label={t("accounts.add")} onPress={() => router.push("/sign-in")} />
      </Group>
    </Page>
  )
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", paddingEnd: 8 },
  main: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, paddingStart: 14 },
  flex: { flex: 1, minWidth: 0 },
  label: { fontSize: 16, fontWeight: "500" },
  sub: { fontSize: 13, marginTop: 1 },
  out: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
})
