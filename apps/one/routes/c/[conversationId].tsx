import { useParams } from "one"
import { NotFoundPane } from "../../src/app/NotFoundPane.tsx"
import { useUi } from "../../src/app/ui.ts"
import { ConversationPane } from "../../src/features/conversation/ConversationPane.tsx"

// A Chat or Bot chat; its native header comes from the pane (NativeHeader).
export default function ConversationRoute() {
  const conversationId = useParams<{ conversationId: string }>().conversationId ?? ""
  const missing = useUi((u) => u.missing === conversationId)
  return missing ? <NotFoundPane /> : <ConversationPane conversationId={conversationId} />
}
