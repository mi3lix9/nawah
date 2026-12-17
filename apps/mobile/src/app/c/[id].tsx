import { lastActiveRoot } from "@nawah/client"
import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router"
import { useCallback, useEffect, useRef } from "react"
import type { TextInputInstance } from "react-native"
import { useSessionState } from "../../bridge/provider.tsx"
import { ConversationBody } from "../../features/conversation/body.tsx"
import { BotHeader, ConversationHeader } from "../../features/conversation/headers.tsx"
import { threadHref } from "../../features/conversation/hooks.ts"
import { focusRequests } from "../../features/conversation/local.ts"

/** A chat, group chat or Bot chat (web: `features/conversation/view.ts`, `features/bot/view.ts`). */
export default function Conversation() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { store } = useSessionState()
  const view = store.conversations[id]
  const list = store.messages[id]
  const input = useRef<TextInputInstance>(null)
  const kind = view?.conversation.kind

  // A room opened by its conversation id belongs on the room screen.
  const c = view?.conversation
  useEffect(() => {
    if (c?.kind === "room" && c.groupId && c.roomId) router.replace(`/g/${c.groupId}/r/${c.roomId}`)
  }, [c])

  // Opening a Bot chat opens its last active thread, once per visit.
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current || kind !== "bot-chat" || !list) return
    opened.current = true
    const root = lastActiveRoot(list)
    if (root) router.push(threadHref(root.id))
  }, [kind, list])

  useFocusEffect(
    useCallback(() => {
      if (focusRequests.delete(id)) setTimeout(() => input.current?.focus(), 250)
    }, [id]),
  )

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      {kind === "bot-chat" && view ? (
        <BotHeader view={view} onNewThread={() => input.current?.focus()} />
      ) : (
        <ConversationHeader view={view} />
      )}
      <ConversationBody conversationId={id} inputRef={input} />
    </>
  )
}
