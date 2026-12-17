import type { GroupView } from "@nawah/client"
import type { Room } from "@nawah/contracts"
import { Stack } from "expo-router"
import { StyleSheet, View } from "react-native"
import { useColors } from "../../theme.ts"
import { ConversationBody } from "../conversation/index.ts"
import { GroupMenuButton, GroupTitle } from "./header.tsx"

/**
 * A room: header with the room and its Group, and its messages. A one-room Group's header is the Group's
 * (photo, name) with the Group menu (SPEC §10.3). `ConversationBody` keeps it open and read while on screen.
 */
export const RoomView = ({ view, room }: { view: GroupView; room: Room }) => {
  const c = useColors()
  return (
    <View style={[s.screen, { backgroundColor: c.bg }]}>
      <Stack.Screen
        options={{
          headerTitle: () => <GroupTitle view={view} room={room} />,
          headerRight: view.rooms.length === 1 ? () => <GroupMenuButton groupId={view.group.id} /> : undefined,
        }}
      />
      <ConversationBody conversationId={room.conversationId} />
    </View>
  )
}

const s = StyleSheet.create({
  screen: { flex: 1 },
})
