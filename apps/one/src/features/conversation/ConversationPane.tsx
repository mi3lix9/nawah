// Port of ConversationPane (apps/web/src/features/conversation/view.ts): the top bar (or the selection bar), the
// messages over the wallpaper with the "N new messages" divider, typing and pending rows, and the composer. A
// threads-mode Bot chat shows its Bot page instead. On Android/iOS the header is the native one (NativeHeader).
import { firstUnread } from "@nawah/client"
import { useRef } from "react"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { BotChatHeader, BotThreadsPage, NeedsYouStrip } from "../bot/chat.tsx"
import { botOfChat, isBotThreads } from "../bot/mode.ts"
import { Composer } from "./Composer.tsx"
import { ConversationHeader } from "./Header.tsx"
import { loadOlder, useOpenConversation } from "./load.ts"
import { messageRows, useTailRows } from "./MessageList.tsx"
import { NativeHeader } from "./NativeHeader.tsx"
import { Scroller } from "./Scroller.tsx"
import { SelectBar, useSelected } from "./select.tsx"
import { BackPill } from "./topbar.tsx"

const web = process.env.ONE_PLATFORM === "web"

/** Scrolling up past the loaded pages loads the next older one, one at a time, until there's none. */
const useLoadOlder = (conversationId: string) => {
  const session = useSession()
  const state = useRef({ id: conversationId, busy: false, done: false })
  if (state.current.id !== conversationId) state.current = { id: conversationId, busy: false, done: false }
  return () => {
    const s = state.current
    const first = session.getState().store.messages[conversationId]?.[0]
    if (s.busy || s.done || !first || first.seq <= 1) return
    s.busy = true
    loadOlder(session, conversationId, first.seq).then(
      (n) => ((s.busy = false), (s.done = n === 0)),
      () => (s.busy = false),
    )
  }
}

export const ConversationPane = ({ conversationId }: { conversationId: string }) => {
  const { store } = useSessionState()
  const unread = useOpenConversation(conversationId)
  const selected = useSelected("main", conversationId)
  const tail = useTailRows(conversationId, null)
  const onTop = useLoadOlder(conversationId)
  const view = store.conversations[conversationId]
  const list = store.messages[conversationId]
  if (!view || !list)
    return (
      <div role="status" className="flex flex-1 items-center justify-center text-sm text-[var(--muted)]">
        {t("common.loading")}
      </div>
    )
  const bot = view.conversation.kind === "bot-chat" ? botOfChat(store, conversationId) : undefined
  if (isBotThreads(store, conversationId))
    return (
      <>
        <NativeHeader view={view} />
        <BotThreadsPage conversationId={conversationId} />
      </>
    )
  const header = selected ? (
    <SelectBar list={selected} glass />
  ) : !web ? null : bot ? (
    <BotChatHeader conversationId={conversationId} back={<BackPill />} />
  ) : (
    <ConversationHeader view={view} />
  )
  return (
    <section aria-label={t("conversation")} className="glass-frame flex min-h-0 min-w-0 flex-1 flex-col">
      <NativeHeader view={view} />
      {header}
      {bot ? <NeedsYouStrip bot={bot} /> : null}
      <Scroller
        glass
        label={t("body.messages")}
        listClassName="pt-4 pb-2"
        onTop={onTop}
        empty={
          list.length === 0 ? (
            <li className="px-6 py-16 text-center text-sm text-[var(--muted)]">
              <span className="rounded-md bg-[var(--bg)] px-3 py-1">{t("body.empty")}</span>
            </li>
          ) : null
        }
        rows={[
          ...messageRows(store, list, {
            conversationId,
            context: "main",
            unread: unread
              ? // What arrives while I'm here isn't new to me: the count stays as it opened.
                firstUnread(
                  list.filter((m) => m.seq <= unread.until),
                  unread.seq,
                  store.me?.person.id ?? null,
                )
              : null,
          }),
          ...tail,
        ]}
      />
      <Composer conversationId={conversationId} threadRootId={null} />
    </section>
  )
}
