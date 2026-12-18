import { router } from "expo-router"
import { useState } from "react"
import { StyleSheet, View } from "react-native"
import { useSessionState } from "../../bridge/provider.tsx"
import { botThreads } from "../bot/logic.ts"
import { PinnedThreads, ThreadsButton, ThreadsDrawer, useBotThreadList } from "../bot/threads.tsx"
import { t } from "../../i18n/index.ts"
import { useSizeClass } from "../../layout/useSizeClass.ts"
import { ThreadBody } from "./body.tsx"
import { ThreadHeader } from "./headers.tsx"
import { focusRequests } from "./local.ts"
import { findMessage, threadName, threadStop } from "./logic.ts"

/**
 * A thread with its header, and a Bot's other threads in a drawer (pinned beside it on a tablet).
 * `onPick` switches threads in place; `onNewThread`/`onBack` default to going back to the Bot chat.
 */
export const ThreadView = ({
  rootId,
  onPick,
  onNewThread,
  onBack,
}: {
  rootId: string
  onPick: (rootId: string) => void
  onNewThread?: () => void
  onBack?: (() => void) | null
}) => {
  const { store } = useSessionState()
  const root = findMessage(store, rootId)
  const replies = (store.threads[rootId] ?? []).filter((m) => m.kind !== "bot-step")
  const conversationId = root?.conversationId
  const botChat = conversationId !== undefined && store.conversations[conversationId]?.conversation.kind === "bot-chat"
  const threads = conversationId !== undefined && botThreads(store, conversationId)
  useBotThreadList(threads ? conversationId : null)
  const tablet = useSizeClass() === "tablet"
  const pinned = threads && tablet
  const [drawer, setDrawer] = useState(false)
  const openDrawer = threads && !pinned ? () => setDrawer(true) : null
  const newThread = botChat
    ? () => {
        // Back to the Bot chat, ready to type: the next message starts a thread.
        setDrawer(false)
        if (onNewThread) return onNewThread()
        focusRequests.add(conversationId)
        router.back()
      }
    : null
  const pick = (id: string) => {
    setDrawer(false)
    if (id !== rootId) onPick(id)
  }
  const header = (
    <ThreadHeader
      rootId={rootId}
      title={threadName(root, root?.kind === "bot-reply" ? t("thread.task") : t("title.thread"))}
      onRename={root ? () => router.push(`/t/${rootId}/rename`) : null}
      stop={threadStop(store, root, replies)}
      onNewThread={newThread}
      onThreads={openDrawer}
      {...(onBack !== undefined && { onBack })}
    />
  )
  return (
    <>
      <View style={s.row}>
        {pinned && conversationId ? (
          <PinnedThreads conversationId={conversationId} current={rootId} onPick={pick} onNewThread={newThread!} />
        ) : null}
        <View style={s.flex}>
          <ThreadBody
            key={rootId}
            rootId={rootId}
            header={header}
            composerLeading={openDrawer ? <ThreadsButton onPress={openDrawer} /> : undefined}
            onSwipeEnd={openDrawer ?? undefined}
          />
        </View>
      </View>
      {threads && !pinned && conversationId ? (
        <ThreadsDrawer
          conversationId={conversationId}
          current={rootId}
          open={drawer}
          onClose={() => setDrawer(false)}
          onPick={pick}
          onNewThread={newThread!}
        />
      ) : null}
    </>
  )
}

const s = StyleSheet.create({ row: { flex: 1, flexDirection: "row" }, flex: { flex: 1, minWidth: 0 } })
