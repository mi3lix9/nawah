import type { GroupView } from "@nawah/client"
import type { Room } from "@nawah/contracts"
import { Stack } from "expo-router"
import type { ReactNode } from "react"
import { StyleSheet, View } from "react-native"
import { useColors } from "../../theme.ts"
import { ConversationBody } from "../conversation/index.ts"
import { RoomHeader, SelectionCancel, SelectionTitle } from "../conversation/headers.tsx"
import { useSelection } from "../conversation/local.ts"
import { GroupTitle } from "./header.tsx"

/**
 * A room: header with the room and its Group, and its messages. A one-room Group's header is the Group's
 * (photo, name) with the Group menu (SPEC §10.3). `ConversationBody` keeps it open and read while on screen.
 */
export const RoomView = ({
  view,
  room,
  headerRight,
}: {
  view: GroupView
  room: Room
  /** A split screen's own header buttons (Group menu, members) under the native bar; else (a phone) the floating one. */
  headerRight?: () => ReactNode
}) => {
  const c = useColors()
  const selected = useSelection(room.conversationId)
  // A phone (no split-screen buttons): the web's floating header over the wallpaper, not the native bar.
  if (!headerRight)
    return (
      <View style={s.screen}>
        <Stack.Screen options={{ headerShown: false }} />
        <ConversationBody conversationId={room.conversationId} header={<RoomHeader view={view} room={room} />} />
      </View>
    )
  return (
    <View style={[s.screen, { backgroundColor: c.bg }]}>
      <Stack.Screen
        options={
          selected
            ? {
                headerBackVisible: false,
                headerLeft: () => <SelectionCancel />,
                headerTitle: () => <SelectionTitle count={selected.length} />,
                // A function, not undefined: undefined may leave the previous right item in place.
                headerRight: () => null,
              }
            : {
                headerBackVisible: true,
                headerLeft: undefined,
                headerTitle: () => <GroupTitle view={view} room={room} />,
                headerRight,
              }
        }
      />
      <ConversationBody conversationId={room.conversationId} />
    </View>
  )
}

const s = StyleSheet.create({
  screen: { flex: 1 },
})
