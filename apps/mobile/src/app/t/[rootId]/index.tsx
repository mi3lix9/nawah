import { router, Stack, useLocalSearchParams } from "expo-router"
import { useSessionState } from "../../../bridge/provider.tsx"
import { ThreadBody } from "../../../features/conversation/body.tsx"
import { ThreadHeader } from "../../../features/conversation/headers.tsx"
import { findMessage, threadName, threadStop } from "../../../features/conversation/logic.ts"
import { focusRequests } from "../../../features/conversation/local.ts"
import { t } from "../../../i18n/index.ts"

/** A thread, stacked over its chat on a phone (web: `features/thread/view.ts`, SPEC §10.3). */
export default function Thread() {
  const { rootId } = useLocalSearchParams<{ rootId: string }>()
  const { store } = useSessionState()
  const root = findMessage(store, rootId)
  const replies = (store.threads[rootId] ?? []).filter((m) => m.kind !== "bot-step")
  const conversationId = root?.conversationId
  const botChat = conversationId !== undefined && store.conversations[conversationId]?.conversation.kind === "bot-chat"
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <ThreadHeader
        rootId={rootId}
        title={threadName(root, root?.kind === "bot-reply" ? t("thread.task") : t("title.thread"))}
        onRename={root ? () => router.push(`/t/${rootId}/rename`) : null}
        stop={threadStop(store, root, replies)}
        onThreads={botChat ? () => (router.canGoBack() ? router.back() : router.replace(`/c/${conversationId}`)) : null}
        onNewThread={
          botChat
            ? () => {
                // Back to the Bot chat, ready to type: the next message starts a thread.
                focusRequests.add(conversationId)
                router.back()
              }
            : null
        }
      />
      <ThreadBody rootId={rootId} />
    </>
  )
}
