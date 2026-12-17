import type { GroupView } from "@nawah/client"
import { isBotMember } from "@nawah/contracts"
import { colorFor } from "@nawah/ui/names"
import { router } from "expo-router"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { Avatar, Icon } from "../../components/ui.tsx"
import { useColors } from "../../theme.ts"

export const memberLine = (view: GroupView) => {
  const people = view.members.filter((m) => !isBotMember(m.memberId)).length
  const bots = view.members.length - people
  return `${people} member${people === 1 ? "" : "s"}${bots ? ` · ${bots} Bot${bots === 1 ? "" : "s"}` : ""}`
}

/** The header's Group name and member count, as the web's rooms sidebar header. */
export const GroupTitle = ({ view, sub }: { view: GroupView; sub?: string }) => {
  const c = useColors()
  return (
    <View style={s.titleRow}>
      <Avatar name={view.group.name} color={colorFor(view.group.name)} shape="square" size={32} />
      <View style={{ flexShrink: 1 }}>
        <Text numberOfLines={1} style={[s.title, { color: c.ink }]}>
          {sub ?? view.group.name}
        </Text>
        <Text numberOfLines={1} style={[s.sub, { color: c.muted }]}>
          {sub ? view.group.name : memberLine(view)}
        </Text>
      </View>
    </View>
  )
}

export const GroupMenuButton = ({ groupId }: { groupId: string }) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel="Group menu"
    hitSlop={8}
    onPress={() => router.push(`/g/${groupId}/menu`)}
  >
    <Icon name="chevronDown" size={22} />
  </Pressable>
)

const s = StyleSheet.create({
  titleRow: { flexDirection: "row", alignItems: "center", gap: 10, maxWidth: 260 },
  title: { fontSize: 17, fontWeight: "600" },
  sub: { fontSize: 12 },
})
