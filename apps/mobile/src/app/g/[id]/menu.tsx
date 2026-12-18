import { router, useLocalSearchParams } from "expo-router"
import { Platform, Pressable, StyleSheet, Text, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useSession, useSessionState } from "../../../bridge/provider.tsx"
import { confirmDestructive } from "../../../components/feel.ts"
import { toast } from "../../../components/toast.tsx"
import { Icon } from "../../../components/ui.tsx"
import { type GroupMenuItem, groupMenu } from "../../../features/group/logic.ts"
import { t } from "../../../i18n/index.ts"
import { useColors } from "../../../theme.ts"

type Item = { label: string; icon: Parameters<typeof Icon>[0]["name"]; danger?: boolean; onPress: () => void }

/** The Group menu: Settings, Add room, Invite, Add Bot, Leave (`groupMenu` says which). */
export default function GroupMenu() {
  const c = useColors()
  const bottom = useSafeAreaInsets().bottom
  const session = useSession()
  const { id } = useLocalSearchParams<{ id: string }>()
  const view = useSessionState().store.groups[id]
  const open = (to: GroupMenuItem) => () => router.replace(`/g/${id}/${to}`)
  const all: Record<GroupMenuItem, Item> = {
    settings: { label: t("me.settings"), icon: "settings", onPress: open("settings") },
    "add-room": { label: t("group.addRoom"), icon: "plus", onPress: open("add-room") },
    invite: { label: t("group.invite"), icon: "link", onPress: open("invite") },
    "add-bot": { label: t("group.addBot"), icon: "bot", onPress: open("add-bot") },
    leave: {
      label: t("group.leave"),
      icon: "logout",
      danger: true,
      onPress: () =>
        confirmDestructive({
          title: t("gs.leaveTitle", { name: view?.group.name ?? "" }),
          body: t("gs.leaveHint"),
          action: t("group.leave"),
          onConfirm: () =>
            void session.call("groups.leave", { groupId: id as never }).then(
              () => router.dismissTo("/"),
              (e: Error) => toast(e.message),
            ),
        }),
    },
  }
  const items = view ? groupMenu(view.me.role).map((k) => all[k]) : []
  return (
    <View
      accessibilityRole="menu"
      accessibilityLabel={t("group.menu")}
      style={[s.menu, { backgroundColor: c.bg, paddingBottom: bottom + 12 }]}
    >
      {items.map((it) => (
        <Pressable
          key={it.label}
          accessibilityRole="menuitem"
          onPress={it.onPress}
          android_ripple={{ color: c.hover }}
          style={({ pressed }) => [s.item, pressed && Platform.OS === "ios" && { backgroundColor: c.hover }]}
        >
          <Icon name={it.icon} size={20} color={it.danger ? c.danger : c.ink2} />
          <Text style={[s.label, { color: it.danger ? c.danger : c.ink }]}>{it.label}</Text>
        </Pressable>
      ))}
    </View>
  )
}

const s = StyleSheet.create({
  menu: { paddingVertical: 12 },
  item: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 24, paddingVertical: 14 },
  label: { fontSize: 16 },
})
