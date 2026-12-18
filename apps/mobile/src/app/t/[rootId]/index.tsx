import { router, Stack, useLocalSearchParams } from "expo-router"
import { useState } from "react"
import { StyleSheet, View } from "react-native"
import { useSessionState } from "../../../bridge/provider.tsx"
import { botThreads } from "../../../features/bot/logic.ts"
import { PinnedThreads, ThreadsButton, ThreadsDrawer, useBotThreadList } from "../../../features/bot/threads.tsx"
import { ThreadBody } from "../../../features/conversation/body.tsx"
import { ThreadHeader } from "../../../features/conversation/headers.tsx"
import { findMessage, threadName, threadStop } from "../../../features/conversation/logic.ts"
import { focusRequests } from "../../../features/conversation/local.ts"
import { t } from "../../../i18n/index.ts"
import { useSizeClass } from "../../../layout/useSizeClass.ts"

/** A thread, stacked over its chat on a phone (web: `features/thread/view.ts`, SPEC §10.3). */
export default function Thread() {
  const { rootId } = useLocalSearchParams<{ rootId: string }>()
  const { store } = useSessionState()
  const root = findMessage(store, rootId)
  const replies = (store.threads[rootId] ?? []).filter((m) => m.kind !== "bot-step")
  const conversationId = root?.conversationId
  const botChat = conversationId !== undefined && store.conversations[conversationId]?.conversation.kind === "bot-chat"
  // A threads Bot chat's thread: its other threads are one swipe away (drawer), or pinned beside it on a tablet.
  const threads = conversationId !== undefined && botThreads(store, conversationId)
  useBotThreadList(threads ? conversationId : null)
  const wide = useSizeClass() === "tablet"
  const pinned = threads && wide
  const [drawer, setDrawer] = useState(false)
  const openDrawer = threads && !pinned ? () => setDrawer(true) : null
  const newThread = botChat
    ? () => {
        // Back to the Bot chat, ready to type: the next message starts a thread.
        setDrawer(false)
        focusRequests.add(conversationId)
        router.back()
      }
    : null
  // Switching threads keeps this screen: no new page on the stack for every thread picked.
  const pick = (id: string) => {
    setDrawer(false)
    if (id !== rootId) router.setParams({ rootId: id })
  }
  const header = (
    <ThreadHeader
      rootId={rootId}
      title={threadName(root, root?.kind === "bot-reply" ? t("thread.task") : t("title.thread"))}
      onRename={root ? () => router.push(`/t/${rootId}/rename`) : null}
      stop={threadStop(store, root, replies)}
      onNewThread={newThread}
      onThreads={openDrawer}
    />
  )
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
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
