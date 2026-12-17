import type { GroupView } from "@nawah/client"
import type { Room } from "@nawah/contracts"
import { router } from "expo-router"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { Icon } from "../../components/ui.tsx"
import { t } from "../../i18n/index.ts"
import { useColors } from "../../theme.ts"
import { groupTitles } from "./logic.ts"
import { GroupAvatar } from "../photo/photo.tsx"

/** The header's Group photo and words: a one-room Group (or the rooms list) names the Group; a room names itself. */
export const GroupTitle = ({ view, room }: { view: GroupView; room?: Room }) => {
  const c = useColors()
  const t = groupTitles(view, room ?? null)
  return (
    <View style={s.titleRow}>
      <GroupAvatar group={view.group} size={32} />
      <View style={{ flexShrink: 1 }}>
        <Text numberOfLines={1} style={[s.title, { color: c.ink }]}>
          {t.title}
        </Text>
        <Text numberOfLines={1} style={[s.sub, { color: c.muted }]}>
          {t.sub}
        </Text>
      </View>
    </View>
  )
}

export const GroupMenuButton = ({ groupId }: { groupId: string }) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={t("group.menu")}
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
