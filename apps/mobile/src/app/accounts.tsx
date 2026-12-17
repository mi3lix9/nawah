import { router } from "expo-router"
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native"
import { useAccounts } from "../accounts/provider.tsx"
import { Button } from "../components/ui.tsx"
import { t } from "../i18n/index.ts"
import { useColors } from "../theme.ts"

/** Like Slack's workspace switcher: every signed-in account, on any server. */
export default function Accounts() {
  const c = useColors()
  const { state, label, switchTo, signOut } = useAccounts()
  return (
    <FlatList
      style={{ backgroundColor: c.bg }}
      data={state?.accounts ?? []}
      keyExtractor={(a) => a.id}
      renderItem={({ item: a }) => {
        const active = a.id === state?.activeId
        return (
          <View style={[s.row, { borderColor: c.rule }, active && { backgroundColor: c.selected }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={s.main}
              onPress={() => switchTo(a.id).then(() => router.back())}
            >
              <View style={[s.avatar, { backgroundColor: a.person.avatarColor }]}>
                <Text style={s.initial}>{a.person.displayName.slice(0, 1).toUpperCase()}</Text>
              </View>
              <Text numberOfLines={1} style={[s.label, { color: c.ink }]}>
                {label(a)}
              </Text>
            </Pressable>
            <Button kind="danger" label={t("common.signOut")} onPress={() => signOut(a.id)} />
          </View>
        )
      }}
      ListFooterComponent={<Button kind="plain" label={t("accounts.add")} onPress={() => router.push("/sign-in")} />}
    />
  )
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", borderBottomWidth: StyleSheet.hairlineWidth, paddingStart: 16 },
  main: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  initial: { color: "#ffffff", fontWeight: "700" },
  label: { flex: 1, fontSize: 16 },
})
