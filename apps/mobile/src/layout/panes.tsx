// The right side of a split screen: the open chat, or a calm empty pane over the wallpaper.
import { type ReactNode, useRef, useState } from "react"
import { StyleSheet, Text, type TextInputInstance, View } from "react-native"
import Animated, { FadeIn } from "react-native-reanimated"
import { Wallpaper } from "../components/wallpaper.tsx"
import { ChatView } from "../features/conversation/chat-view.tsx"
import { focusRequests } from "../features/conversation/local.ts"
import { ThreadView } from "../features/conversation/thread-view.tsx"
import { type Colors, useColors } from "../theme.ts"
import { isDark } from "./tint.ts"

/** `--glass-bg`: the page at `--glass-mix` (76% light, 66% dark) over the wallpaper. */
export const glassBg = (c: Colors) =>
  /^#[0-9a-f]{6}$/i.test(c.bg) ? `${c.bg}${Math.round((isDark(c.bg) ? 0.66 : 0.76) * 255).toString(16)}` : c.bg

/** A list screen on the phone as the web's `.sidebar-panel`: glass over the theme's wallpaper. */
export const GlassPage = ({ children }: { children: ReactNode }) => {
  const c = useColors()
  return (
    <Wallpaper>
      <View style={[s.flex, { backgroundColor: glassBg(c) }]}>{children}</View>
    </Wallpaper>
  )
}

/** A side panel floating over the wallpaper as the web's glass cards (`.group-card`, the members panel). */
export const floatingCard = (c: Colors, side: "start" | "end") =>
  ({
    margin: 8,
    [side === "start" ? "marginEnd" : "marginStart"]: 0,
    borderRadius: 14,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: c.ruleStrong,
    backgroundColor: glassBg(c),
  }) as const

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
