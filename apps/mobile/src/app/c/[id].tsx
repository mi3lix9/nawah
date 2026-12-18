import { router, Stack, useLocalSearchParams } from "expo-router"
import { useEffect, useRef } from "react"
import type { TextInputInstance } from "react-native"
import { useSessionState } from "../../bridge/provider.tsx"
import { ChatView } from "../../features/conversation/chat-view.tsx"

/** A chat or Bot chat screen. */
export default function Conversation() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const c = useSessionState().store.conversations[id]?.conversation
  const input = useRef<TextInputInstance>(null)
  // A room opened by its conversation id belongs on the room screen.
  useEffect(() => {
    if (c?.kind === "room" && c.groupId && c.roomId) router.replace(`/g/${c.groupId}/r/${c.roomId}`)
  }, [c])
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <ChatView id={id} input={input} />
    </>
  )
}
