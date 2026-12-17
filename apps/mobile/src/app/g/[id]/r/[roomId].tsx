import { router, Stack, useLocalSearchParams } from "expo-router"
import { useEffect } from "react"
import { RoomView } from "../../../../features/group/RoomView.tsx"
import { useGroup } from "../../../../features/group/useGroup.ts"

export default function Room() {
  const { id, roomId } = useLocalSearchParams<{ id: string; roomId: string }>()
  const view = useGroup(id)
  const room = view?.rooms.find((r) => r.room.id === roomId)?.room
  // The room went away (deleted, or I left): back to the Group.
  useEffect(() => {
    if (view && !room) router.replace(`/g/${id}`)
  }, [view, room, id])
  return view && room ? <RoomView view={view} room={room} /> : <Stack.Screen options={{ title: "" }} />
}
