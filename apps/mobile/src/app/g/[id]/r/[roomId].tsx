import { router, Stack, useLocalSearchParams } from "expo-router"
import { useEffect } from "react"
import { RoomView } from "../../../../features/group/RoomView.tsx"
import { useGroup } from "../../../../features/group/useGroup.ts"
import { groupPane, setOpen } from "../../../../layout/open.ts"
import { useSizeClass } from "../../../../layout/useSizeClass.ts"

export default function Room() {
  const { id, roomId } = useLocalSearchParams<{ id: string; roomId: string }>()
  const view = useGroup(id)
  const wide = useSizeClass() !== "phone"
  const room = view?.rooms.find((r) => r.room.id === roomId)?.room
  // The room went away (deleted, or I left): back to the Group.
  useEffect(() => {
    if (view && !room) router.replace(`/g/${id}`)
  }, [view, room, id])
  // Unfolded or rotated wide: the Group screen shows this room beside its rooms list.
  useEffect(() => {
    if (!wide) return
    setOpen(groupPane(id), roomId)
    router.dismissTo(`/g/${id}`)
  }, [wide, id, roomId])
  return view && room ? <RoomView view={view} room={room} /> : <Stack.Screen options={{ title: "" }} />
}
