import { useParams } from "one"
import { useGroupLoad } from "../../../../src/app/loads.ts"
import { openConversationId } from "../../../../src/app/nav.ts"
import { NotFoundPane } from "../../../../src/app/NotFoundPane.tsx"
import { ScreenTitle } from "../../../../src/app/ScreenTitle.tsx"
import { ConversationPane } from "../../../../src/features/conversation/ConversationPane.tsx"
import { useSessionState } from "../../../../src/session/provider.tsx"

export default function RoomRoute() {
  const { groupId = "", roomId = "" } = useParams<{ groupId: string; roomId: string }>()
  const { missing } = useGroupLoad(groupId, roomId)
  const { store } = useSessionState()
  const open = openConversationId({ _tag: "Room", groupId, roomId }, store, true)
  const room = store.groups[groupId]?.rooms.find((r) => r.room.id === roomId)
  if (missing) return <NotFoundPane />
  return (
    <>
      <ScreenTitle title={room?.room.name ?? ""} />
      {open ? <ConversationPane conversationId={open} /> : null}
    </>
  )
}
