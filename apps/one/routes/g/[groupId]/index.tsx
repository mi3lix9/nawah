import { useParams } from "one"
import { useGroupLoad } from "../../../src/app/loads.ts"
import { useMobile } from "../../../src/app/mobile.ts"
import { openConversationId } from "../../../src/app/nav.ts"
import { NotFoundPane } from "../../../src/app/NotFoundPane.tsx"
import { ScreenTitle } from "../../../src/app/ScreenTitle.tsx"
import { ConversationPane } from "../../../src/features/conversation/ConversationPane.tsx"
import { RoomsSidebar } from "../../../src/features/shell/RoomsSidebar.tsx"
import { useSessionState } from "../../../src/session/provider.tsx"

// A Group: its one room, or its first room on a wide screen; a phone with 2+ rooms shows the rooms list (on the web
// the shell's rooms pane, on native this screen).
export default function GroupRoute() {
  const groupId = useParams<{ groupId: string }>().groupId ?? ""
  const { missing } = useGroupLoad(groupId)
  const { store } = useSessionState()
  const mobile = useMobile()
  const open = openConversationId({ _tag: "Group", groupId }, store, mobile)
  const view = store.groups[groupId]
  if (missing) return <NotFoundPane />
  return (
    <>
      <ScreenTitle title={view?.group.name ?? ""} />
      {open ? (
        <ConversationPane conversationId={open} />
      ) : view && process.env.ONE_PLATFORM !== "web" ? (
        <RoomsSidebar groupId={groupId} />
      ) : null}
    </>
  )
}
