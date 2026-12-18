// The right side of a split screen: the open chat, or a calm empty pane over the wallpaper.
import { useRef } from "react"
import { StyleSheet, Text, type TextInputInstance, View } from "react-native"
import Animated, { FadeIn } from "react-native-reanimated"
import { useSessionState } from "../bridge/provider.tsx"
import { Wallpaper } from "../components/wallpaper.tsx"
import { ConversationBody } from "../features/conversation/body.tsx"
import { BotHeader, ConversationHeader } from "../features/conversation/headers.tsx"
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

/** A chat or Bot chat beside the Chats list: the same header and body as `app/c/[id].tsx`. */
export const ChatPane = ({ id }: { id: string }) => {
  const view = useSessionState().store.conversations[id]
  const input = useRef<TextInputInstance>(null)
  return (
    <Animated.View key={id} entering={FadeIn.duration(160)} style={s.flex}>
      {view?.conversation.kind === "bot-chat" ? (
        <BotHeader view={view} onNewThread={() => input.current?.focus()} />
      ) : (
        <ConversationHeader view={view} />
      )}
      <ConversationBody conversationId={id} inputRef={input} />
    </Animated.View>
  )
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  pill: { borderRadius: 999, overflow: "hidden", paddingHorizontal: 14, paddingVertical: 6, fontSize: 14 },
})
