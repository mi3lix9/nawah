import { router, useFocusEffect } from "expo-router"
import { type RefObject, useCallback, useState } from "react"
import { StyleSheet, type TextInputInstance, View } from "react-native"
import { useSessionState } from "../../bridge/provider.tsx"
import { useSizeClass } from "../../layout/useSizeClass.ts"
import { botThreadRows, botThreads } from "../bot/logic.ts"
import { NewThreadBar, PinnedThreads, ThreadsButton, ThreadsDrawer, useBotThreadList } from "../bot/threads.tsx"
import { ConversationBody } from "./body.tsx"
import { BotHeader, ConversationHeader } from "./headers.tsx"
import { threadHref, useOpenLastThread } from "./hooks.ts"
import { focusRequests } from "./local.ts"

/**
 * A chat or Bot chat with its header (web: `features/conversation/view.ts`, `features/bot/chat.ts`).
 * `openThread` opens a Bot thread (default: push the thread screen); `hideBack` inside a pane; `openLast` false skips
 * opening the last thread (a pane coming back from one).
 */
export const ChatView = ({
  id,
  input,
  hideBack = false,
  openThread = (rootId) => router.push(threadHref(rootId)),
  openLast = true,
}: {
  id: string
  input: RefObject<TextInputInstance | null>
  hideBack?: boolean
  openThread?: (rootId: string) => void
  openLast?: boolean
}) => {
  const { store } = useSessionState()
  const view = store.conversations[id]
  // A threads Bot chat: talk happens in threads; the list is for picking one, the drawer holds them all.
  const threads = botThreads(store, id)
  useBotThreadList(threads ? id : null)
  const tablet = useSizeClass() === "tablet"
  const pinned = threads && tablet
  const [drawer, setDrawer] = useState(false)
  const [composing, setComposing] = useState(false)
  const compose = () => {
    setDrawer(false)
    setComposing(true)
    setTimeout(() => input.current?.focus(), 250)
  }

  useOpenLastThread(id, openThread, openLast)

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
    openThread(rootId)
  }
  // No composer out of a thread, except to start one, or while there are none yet.
  const showComposer = !threads || composing || botThreadRows(store, id).length === 0
  const header =
    view?.conversation.kind === "bot-chat" ? (
      <BotHeader view={view} onNewThread={compose} onThreads={openDrawer} hideBack={hideBack} />
    ) : (
      <ConversationHeader view={view} hideBack={hideBack} />
    )
  return (
    <>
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
