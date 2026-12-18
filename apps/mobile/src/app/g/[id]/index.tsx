import { orderedRooms } from "@nawah/client"
import { router, Stack, useLocalSearchParams, usePathname } from "expo-router"
import { useEffect, useState } from "react"
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native"
import { Icon } from "../../../components/ui.tsx"
import { GroupMenuButton, GroupTitle } from "../../../features/group/header.tsx"
import { RoomView } from "../../../features/group/RoomView.tsx"
import { useGroup } from "../../../features/group/useGroup.ts"
import { t } from "../../../i18n/index.ts"
import { MembersPanel } from "../../../layout/members.tsx"
import { groupPane, setOpen, useOpen } from "../../../layout/open.ts"
import { Wallpaper } from "../../../components/wallpaper.tsx"
import { EmptyPane, floatingCard, GlassPage } from "../../../layout/panes.tsx"
import { RoomsList } from "../../../layout/rooms.tsx"
import { useSizeClass } from "../../../layout/useSizeClass.ts"
import { useColors } from "../../../theme.ts"

/** Members beside the room from this window width; narrower windows show them behind a header button. */
const MEMBERS_FROM = 1100

/**
 * A Group. Phone: the web's phone "rooms" pane (`apps/web/src/shell/RoomsSidebar.ts`), each room pushed; a one-room
 * Group opens its room. Foldable and tablet: rooms | room | members side by side, as Slack's tablet layout.
 */
export default function Group() {
  const c = useColors()
  const { id } = useLocalSearchParams<{ id: string }>()
  const view = useGroup(id)
  const wide = useSizeClass() !== "phone"
  const width = useWindowDimensions().width
  const pane = groupPane(id)
  const open = useOpen(pane)
  const path = usePathname()
  const [members, setMembers] = useState<boolean | null>(null) // null: by window width
  const showMembers = members ?? width >= MEMBERS_FROM

  // Folding back to a phone keeps the open room: it is pushed over the rooms list.
  useEffect(() => {
    if (!wide && open && path === `/g/${id}`) {
      setOpen(pane, null)
      router.push(`/g/${id}/r/${open}`)
    }
  }, [wide, open, path, id, pane])

  if (!view) return <Stack.Screen options={{ title: "" }} />
  const rooms = orderedRooms(view)

  if (!wide) {
    // A one-room Group is its room; it becomes the rooms list the moment a second room appears.
    if (rooms.length === 1) return <RoomView view={view} room={rooms[0]!.room} />
    return (
      <>
        <Stack.Screen
          options={{
            headerTitle: () => <GroupTitle view={view} />,
            headerRight: () => <GroupMenuButton groupId={id} />,
          }}
        />
        <GlassPage>
          <RoomsList view={view} onOpen={(roomId) => router.push(`/g/${id}/r/${roomId}`)} />
        </GlassPage>
      </>
    )
  }

  const room = (rooms.find((r) => r.room.id === open) ?? rooms[0])?.room
  const right = () => (
    <View style={s.actions}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("shell.toggleMembers")}
        accessibilityState={{ selected: showMembers }}
        hitSlop={8}
        onPress={() => setMembers(!showMembers)}
        style={[s.toggle, showMembers && { backgroundColor: c.accentSoft }]}
      >
        <Icon name="users" size={20} color={showMembers ? c.accent : c.ink} />
      </Pressable>
      <GroupMenuButton groupId={id} />
    </View>
  )
  // The web's floating glass cards over one wallpaper: rooms at the start, members at the end.
  return (
    <Wallpaper>
      <View style={s.split}>
        {rooms.length > 1 ? (
          <View style={[s.rooms, floatingCard(c, "start")]}>
            <RoomsList view={view} open={room?.id} onOpen={(roomId) => setOpen(pane, roomId)} />
          </View>
        ) : null}
        <View style={s.flex}>
          {room ? (
            <RoomView key={room.id} view={view} room={room} headerRight={right} />
          ) : (
            <>
              <Stack.Screen options={{ headerTitle: () => <GroupTitle view={view} />, headerRight: right }} />
              <EmptyPane line={t("shell.pickRoom")} />
            </>
          )}
        </View>
        {showMembers ? (
          <View style={[s.members, floatingCard(c, "end")]}>
            <MembersPanel view={view} onClose={() => setMembers(false)} />
          </View>
        ) : null}
      </View>
    </Wallpaper>
  )
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  split: { flex: 1, flexDirection: "row" },
  rooms: { width: 280 },
  members: { width: 240 },
  actions: { flexDirection: "row", alignItems: "center", gap: 12 },
  toggle: { borderRadius: 999, padding: 6 },
})
