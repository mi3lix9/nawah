import { router, useLocalSearchParams } from "expo-router"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useSession, useSessionState } from "../../../bridge/provider.tsx"
import { toast } from "../../../components/toast.tsx"
import { Icon } from "../../../components/ui.tsx"
import { type GroupMenuItem, groupMenu } from "../../../features/group/logic.ts"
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
    settings: { label: "Settings", icon: "settings", onPress: open("settings") },
    "add-room": { label: "Add room", icon: "plus", onPress: open("add-room") },
    invite: { label: "Invite people", icon: "link", onPress: open("invite") },
    "add-bot": { label: "Add Bot", icon: "bot", onPress: open("add-bot") },
    leave: {
      label: "Leave Group",
      icon: "logout",
      danger: true,
      onPress: () =>
        session.call("groups.leave", { groupId: id as never }).then(
          () => router.dismissTo("/"),
          (e: Error) => toast(e.message),
        ),
    },
  }
  const items = view ? groupMenu(view.me.role).map((k) => all[k]) : []
  return (
    <View
      accessibilityRole="menu"
      accessibilityLabel="Group menu"
      style={[s.menu, { backgroundColor: c.bg, paddingBottom: bottom + 12 }]}
    >
      {items.map((it) => (
        <Pressable
          key={it.label}
          accessibilityRole="menuitem"
          onPress={it.onPress}
          style={({ pressed }) => [s.item, pressed && { backgroundColor: c.hover }]}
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
