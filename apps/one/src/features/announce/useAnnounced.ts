import { useEffect } from "react"
import { useVisible } from "../../app/visible.ts"
import { useSession } from "../../session/provider.tsx"
import { heard, sayWords } from "./heard.ts"
import { hush, say } from "./say.ts"

/** Tells a screen reader what comes into this conversation or Thread while it is on screen; null: nothing. */
export const useAnnounced = (conversationId: string | null, rootId: string | null) => {
  const session = useSession()
  const visible = useVisible()
  useEffect(() => {
    if (conversationId === null || !visible) return
    const mine = new Set<string>()
    const off = session.onLive((event, before) => {
      if (event._tag !== "MessageUpserted") return
      const m = event.message
      const kind = heard(before, m, { conversationId, rootId })
      if (kind === null) return
      mine.add(m.id)
      say({ id: m.id, kind, words: () => sayWords(session.getState().store, m) })
    })
    return () => {
      off()
      hush(mine)
    }
  }, [session, conversationId, rootId, visible])
}
