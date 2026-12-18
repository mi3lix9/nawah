// The right side of a split screen: the open chat, or a calm empty pane over the wallpaper.
import { useRef, useState } from "react"
import { StyleSheet, Text, type TextInputInstance, View } from "react-native"
import Animated, { FadeIn } from "react-native-reanimated"
import { Wallpaper } from "../components/wallpaper.tsx"
import { ChatView } from "../features/conversation/chat-view.tsx"
import { focusRequests } from "../features/conversation/local.ts"
import { ThreadView } from "../features/conversation/thread-view.tsx"
import { useColors } from "../theme.ts"

/** Nothing open: the wallpaper and one short line on a soft pill, as Telegram's iPad empty chat pane. */
export const EmptyPane = ({ line }: { line: string }) => {
  const c = useColors()
  return (
    <Wallpaper>
      <View style={s.center}>
        <Text style={[s.pill, { backgroundColor: c.surface, color: c.muted }]}>{line}</Text>
      </View>
    </Wallpaper>
  )
}

/**
 * A chat or Bot chat beside the Chats list, with no Back (the list is right there).
 * A Bot chat's threads open and switch inside the pane; New thread comes back to the Bot chat ready to type.
 */
export const ChatPane = ({ id }: { id: string }) => {
  const input = useRef<TextInputInstance>(null)
  const [thread, setThread] = useState<{ chat: string; rootId: string } | null>(null)
  // The chat whose last thread already opened here: coming back to it must not open it again.
  const [left, setLeft] = useState<string | null>(null)
  if (left !== null && left !== id) setLeft(null) // another chat picked: the next visit opens its last thread again
  const open = (rootId: string) => setThread({ chat: id, rootId })
  const toChat = () => {
    focusRequests.add(id)
    setLeft(id)
    setThread(null)
  }
  if (thread?.chat === id)
    return (
      <Animated.View key={thread.rootId} entering={FadeIn.duration(160)} style={s.flex}>
        <ThreadView rootId={thread.rootId} onPick={open} onNewThread={toChat} onBack={null} />
      </Animated.View>
    )
  return (
    <Animated.View key={id} entering={FadeIn.duration(160)} style={s.flex}>
      <ChatView id={id} input={input} hideBack openThread={open} openLast={left !== id} />
    </Animated.View>
  )
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  pill: { borderRadius: 999, overflow: "hidden", paddingHorizontal: 14, paddingVertical: 6, fontSize: 14 },
})
