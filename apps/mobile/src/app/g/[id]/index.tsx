import { orderedRooms } from "@nawah/client"
import type { RoomWithUnread } from "@nawah/contracts"
import { router, Stack, useLocalSearchParams } from "expo-router"
import { useState } from "react"
import { I18nManager, Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Badge, Icon } from "../../../components/ui.tsx"
import { GroupMenuButton, GroupTitle } from "../../../features/group/header.tsx"
import { RoomView } from "../../../features/group/RoomView.tsx"
import { useGroup } from "../../../features/group/useGroup.ts"
import { t } from "../../../i18n/index.ts"
import { useColors } from "../../../theme.ts"

const RoomRow = ({ groupId, r }: { groupId: string; r: RoomWithUnread }) => {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={[
        `#${r.room.name}`,
        r.mentioned ? t("common.mentionsYouLower") : null,
        r.unread ? t("common.unreadLower") : null,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={() => router.push(`/g/${groupId}/r/${r.room.id}`)}
      style={({ pressed }) => [s.room, pressed && { backgroundColor: c.hover }]}
    >
      <Icon name="hash" size={18} color={c.muted} />
      <Text numberOfLines={1} style={[s.roomName, r.unread ? { color: c.ink, fontWeight: "600" } : { color: c.ink2 }]}>
        {r.room.name}
      </Text>
      <View style={s.badges}>
        {r.mentioned ? <Badge mention label={t("common.mentionsYou")} /> : null}
        {r.unread ? <Badge count={1} label={t("common.unread")} /> : null}
      </View>
    </Pressable>
  )
}

/** The web's phone "rooms" pane (`apps/web/src/shell/RoomsSidebar.ts`); a one-room Group opens its room. */
export default function Group() {
  const c = useColors()
  const { id } = useLocalSearchParams<{ id: string }>()
  const view = useGroup(id)
  const bottom = useSafeAreaInsets().bottom
  const [collapsed, setCollapsed] = useState<ReadonlyArray<string>>([])
  const rooms = view ? orderedRooms(view) : []

  if (!view) return <Stack.Screen options={{ title: "" }} />
  // A one-room Group is its room; it becomes the rooms list the moment a second room appears.
  if (rooms.length === 1) return <RoomView view={view} room={rooms[0]!.room} />
  const bySection = (sectionId: string | null) => rooms.filter((r) => r.room.sectionId === sectionId)
  return (
    <>
      <Stack.Screen
        options={{
          headerTitle: () => <GroupTitle view={view} />,
          headerRight: () => <GroupMenuButton groupId={id} />,
        }}
      />
      <ScrollView
        style={{ backgroundColor: c.bg }}
        contentContainerStyle={s.list}
        accessibilityLabel={t("group.roomsIn", { name: view.group.name })}
      >
        {bySection(null).map((r) => (
          <RoomRow key={r.room.id} groupId={id} r={r} />
        ))}
        {view.sections.map((sec) => {
          const closed = collapsed.includes(sec.id)
          return (
            <View key={sec.id} style={s.section}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: !closed }}
                onPress={() => setCollapsed((x) => (closed ? x.filter((k) => k !== sec.id) : [...x, sec.id]))}
                style={s.sectionHead}
              >
                <View style={closed ? { transform: [{ rotate: I18nManager.isRTL ? "90deg" : "-90deg" }] } : undefined}>
                  <Icon name="chevronDown" size={14} color={c.muted} />
                </View>
                <Text style={[s.sectionName, { color: c.muted }]}>{sec.name.toUpperCase()}</Text>
              </Pressable>
              {closed ? null : bySection(sec.id).map((r) => <RoomRow key={r.room.id} groupId={id} r={r} />)}
            </View>
          )
        })}
      </ScrollView>
      {view.me.role !== "member" ? (
        <View style={[s.footer, { borderTopColor: c.rule, backgroundColor: c.bg, paddingBottom: bottom + 8 }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(`/g/${id}/add-room`)}
            style={({ pressed }) => [s.room, pressed && { backgroundColor: c.hover }]}
          >
            <Icon name="plus" size={18} />
            <Text style={[s.roomName, { color: c.ink2 }]}>{t("group.addRoom")}</Text>
          </Pressable>
        </View>
      ) : null}
    </>
  )
}

const s = StyleSheet.create({
  list: { paddingVertical: 8 },
  room: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 8,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  roomName: { flexShrink: 1, fontSize: 16 },
  badges: { marginStart: "auto", flexDirection: "row", alignItems: "center", gap: 4 },
  section: { marginTop: 8 },
  sectionHead: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 16, paddingVertical: 8 },
  sectionName: { fontSize: 12, fontWeight: "600", letterSpacing: 0.6 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, padding: 8 },
})
