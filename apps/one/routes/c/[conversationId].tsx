import { homeRowTitle } from "@nawah/client"
import { useParams } from "one"
import { ScreenTitle } from "../../src/app/ScreenTitle.tsx"
import { ConversationPane } from "../../src/features/conversation/ConversationPane.tsx"
import { useSessionState } from "../../src/session/provider.tsx"

export default function ConversationRoute() {
  const conversationId = useParams<{ conversationId: string }>().conversationId ?? ""
  const { store } = useSessionState()
  const row = store.home.find((r) => r.type === "conversation" && r.conversation.id === conversationId)
  return (
    <>
      <ScreenTitle title={row ? homeRowTitle(row) : ""} />
      <ConversationPane conversationId={conversationId} />
    </>
  )
}
