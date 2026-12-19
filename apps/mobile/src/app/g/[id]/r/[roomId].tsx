import { router, Stack, useLocalSearchParams } from "expo-router"
import { useEffect, useRef } from "react"
import { toast } from "../../../../components/toast.tsx"
import { RoomView } from "../../../../features/group/RoomView.tsx"
import { useGroup } from "../../../../features/group/useGroup.ts"
import { groupPane, setOpen } from "../../../../layout/open.ts"
import { useSizeClass } from "../../../../layout/useSizeClass.ts"
import { t } from "../../../../i18n/index.ts"

export default function Room() {
  const { id, roomId } = useLocalSearchParams<{ id: string; roomId: string }>()
  const view = useGroup(id)
  const wide = useSizeClass() !== "phone"
  const room = view?.rooms.find((r) => r.room.id === roomId)?.room
  // The room went away (deleted, or a role or an overwrite took ViewRoom while it was open): back to the Group,
  // saying so when it was on screen.
  const seen = useRef(false)
  useEffect(() => {
    if (room) seen.current = true
    if (!view || room) return
    if (seen.current) toast(t("perm.roomGone"))
    router.replace(`/g/${id}`)
  }, [view, room, id])
  // Unfolded or rotated wide: the Group screen shows this room beside its rooms list.
  useEffect(() => {
    if (!wide) return
    setOpen(groupPane(id), roomId)
    router.dismissTo(`/g/${id}`)
  }, [wide, id, roomId])
  return view && room ? <RoomView view={view} room={room} /> : <Stack.Screen options={{ title: "" }} />
}
