// A Group's rooms by Section (web: `apps/web/src/shell/RoomsSidebar.ts`), as the phone screen or a tablet's left column.
import { type GroupView, orderedRooms } from "@nawah/client"
import type { RoomWithUnread } from "@nawah/contracts"
import { router } from "expo-router"
import { useState } from "react"
import { I18nManager, Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import Animated, { ZoomIn } from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Badge, Icon } from "../components/ui.tsx"
import { t } from "../i18n/index.ts"
import { useColors } from "../theme.ts"

const RoomRow = ({ r, on, onOpen }: { r: RoomWithUnread; on: boolean; onOpen: (roomId: string) => void }) => {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityState={{ selected: on }}
      accessibilityLabel={[
        `#${r.room.name}`,
        r.mentioned ? t("common.mentionsYouLower") : null,
        r.unread ? t("common.unreadLower") : null,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={() => onOpen(r.room.id)}
      style={({ pressed }) => [
        s.room,
        on && { backgroundColor: c.selected },
        pressed && { backgroundColor: on ? c.selected : c.hover, transform: [{ scale: 0.985 }] },
      ]}
    >
      <Icon name="hash" size={18} color={on ? c.ink : c.muted} />
      <Text
        numberOfLines={1}
        style={[s.roomName, r.unread || on ? { color: c.ink, fontWeight: "600" } : { color: c.ink2 }]}
      >
        {r.room.name}
      </Text>
      <View style={s.badges}>
        {r.mentioned ? (
          <Animated.View entering={ZoomIn.duration(180)}>
            <Badge mention label={t("common.mentionsYou")} />
          </Animated.View>
        ) : null}
        {r.unread ? (
          <Animated.View entering={ZoomIn.duration(180)}>
            <Badge count={1} label={t("common.unread")} />
          </Animated.View>
        ) : null}
      </View>
    </Pressable>
  )
}

/** Rooms without a Section first, then each Section (collapsible), then Add room for owners and admins. */
export const RoomsList = ({
  view,
  open,
  onOpen,
}: {
  view: GroupView
  open?: string | null
  onOpen: (roomId: string) => void
}) => {
  const c = useColors()
  const bottom = useSafeAreaInsets().bottom
  const [collapsed, setCollapsed] = useState<ReadonlyArray<string>>([])
  const rooms = orderedRooms(view)
  const bySection = (sectionId: string | null) => rooms.filter((r) => r.room.sectionId === sectionId)
  const row = (r: RoomWithUnread) => <RoomRow key={r.room.id} r={r} on={r.room.id === open} onOpen={onOpen} />
  return (
    <View style={s.flex}>
      <ScrollView
        contentContainerStyle={s.list}
        contentInsetAdjustmentBehavior="automatic"
        accessibilityLabel={t("group.roomsIn", { name: view.group.name })}
      >
        {bySection(null).map(row)}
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
              {closed ? null : bySection(sec.id).map(row)}
            </View>
          )
        })}
      </ScrollView>
      {view.me.role !== "member" ? (
        <View style={[s.footer, { borderTopColor: c.rule, paddingBottom: bottom + 8 }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(`/g/${view.group.id}/add-room`)}
            style={({ pressed }) => [s.room, pressed && { backgroundColor: c.hover }]}
          >
            <Icon name="plus" size={18} />
            <Text style={[s.roomName, { color: c.ink2 }]}>{t("group.addRoom")}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  )
}

const s = StyleSheet.create({
  flex: { flex: 1 },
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
