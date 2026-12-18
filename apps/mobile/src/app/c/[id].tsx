import { lastActiveRoot } from "@nawah/client"
import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router"
import { useCallback, useEffect, useRef, useState } from "react"
import { StyleSheet, type TextInputInstance, View } from "react-native"
import { useSessionState } from "../../bridge/provider.tsx"
import { botThreadRows, botThreads } from "../../features/bot/logic.ts"
import {
  NewThreadBar,
  PinnedThreads,
  ThreadsButton,
  ThreadsDrawer,
  useBotThreadList,
} from "../../features/bot/threads.tsx"
import { ConversationBody } from "../../features/conversation/body.tsx"
import { BotHeader, ConversationHeader } from "../../features/conversation/headers.tsx"
import { threadHref } from "../../features/conversation/hooks.ts"
import { focusRequests } from "../../features/conversation/local.ts"
import { useSizeClass } from "../../layout/useSizeClass.ts"

/** A chat or Bot chat (web: `features/conversation/view.ts`, `features/bot/chat.ts`). */
export default function Conversation() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { store } = useSessionState()
  const view = store.conversations[id]
  const list = store.messages[id]
  const input = useRef<TextInputInstance>(null)
  const kind = view?.conversation.kind
  // A threads Bot chat: talk happens in threads; the list is for picking one, the drawer holds them all.
  const threads = botThreads(store, id)
  useBotThreadList(threads ? id : null)
  const wide = useSizeClass() === "tablet"
  const pinned = threads && wide
  const [drawer, setDrawer] = useState(false)
  const [composing, setComposing] = useState(false)
  const compose = () => {
    setDrawer(false)
    setComposing(true)
    setTimeout(() => input.current?.focus(), 250)
  }

  // A room opened by its conversation id belongs on the room screen.
  const c = view?.conversation
  useEffect(() => {
    if (c?.kind === "room" && c.groupId && c.roomId) router.replace(`/g/${c.groupId}/r/${c.roomId}`)
  }, [c])

  // Opening a threads Bot chat opens its last active thread, once per visit.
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

  const openDrawer = threads && !pinned ? () => setDrawer(true) : null
  const pick = (rootId: string) => {
    setDrawer(false)
    router.push(threadHref(rootId))
  }
  // No composer out of a thread, except to start one, or while there are none yet.
  const showComposer = !threads || composing || botThreadRows(store, id).length === 0
  const header =
    kind === "bot-chat" && view ? (
      <BotHeader view={view} onNewThread={compose} onThreads={openDrawer} />
    ) : (
      <ConversationHeader view={view} />
    )
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={s.row}>
        {pinned ? <PinnedThreads conversationId={id} current={null} onPick={pick} onNewThread={compose} /> : null}
        <View style={s.flex}>
          <ConversationBody
            conversationId={id}
            inputRef={input}
            header={header}
            composer={showComposer}
            footer={<NewThreadBar onThreads={openDrawer} onNewThread={compose} />}
            composerLeading={openDrawer ? <ThreadsButton onPress={openDrawer} /> : undefined}
            onSwipeEnd={openDrawer ?? undefined}
          />
        </View>
      </View>
      {threads && !pinned ? (
        <ThreadsDrawer
          conversationId={id}
          current={null}
          open={drawer}
          onClose={() => setDrawer(false)}
          onPick={pick}
          onNewThread={compose}
        />
      ) : null}
    </>
  )
}

const s = StyleSheet.create({ row: { flex: 1, flexDirection: "row" }, flex: { flex: 1, minWidth: 0 } })
