import { lastActiveRoot } from "@nawah/client"
import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router"
import { useCallback, useEffect, useRef, useState } from "react"
import type { TextInputInstance } from "react-native"
import { useSessionState } from "../../bridge/provider.tsx"
import { ConversationBody } from "../../features/conversation/body.tsx"
import { BotHeader, ConversationHeader } from "../../features/conversation/headers.tsx"
import { threadHref } from "../../features/conversation/hooks.ts"
import { focusRequests } from "../../features/conversation/local.ts"

/** A chat or Bot chat (web: `features/conversation/view.ts`, `features/bot/view.ts`). */
export default function Conversation() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { store } = useSessionState()
  const view = store.conversations[id]
  const list = store.messages[id]
  const input = useRef<TextInputInstance>(null)
  const kind = view?.conversation.kind
  const threads = kind === "bot-chat" && view?.members.bots[0]?.bot.chatMode !== "single"
  // A Bot's threads list has no composer until New thread (typing happens in a thread), unless it has none yet.
  const [composing, setComposing] = useState(false)
  const compose = () => (setComposing(true), setTimeout(() => input.current?.focus(), 250))

  // A room opened by its conversation id belongs on the room screen.
  const c = view?.conversation
  useEffect(() => {
    if (c?.kind === "room" && c.groupId && c.roomId) router.replace(`/g/${c.groupId}/r/${c.roomId}`)
  }, [c])

  // Opening a threads-mode Bot chat opens its last active thread, once per visit.
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current || !threads || !list) return
    opened.current = true
    const root = lastActiveRoot(list)
    if (root) router.push(threadHref(root.id))
  }, [threads, list])

  // New thread from a thread's header comes back here ready to type; leaving hides the composer again.
  useFocusEffect(
    useCallback(() => {
      if (focusRequests.delete(id)) compose()
      return () => setComposing(false)
    }, [id]),
  )

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      {kind === "bot-chat" && view ? (
        <BotHeader view={view} onNewThread={compose} />
      ) : (
        <ConversationHeader view={view} />
      )}
      <ConversationBody
        conversationId={id}
        inputRef={input}
        composer={!threads || composing || (list !== undefined && lastActiveRoot(list) === null)}
      />
    </>
  )
}
