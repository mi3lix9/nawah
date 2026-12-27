// Port of ConversationPane (apps/web/src/features/conversation/view.ts): the top bar (or the selection bar), the
// messages over the wallpaper with the "N new messages" divider, typing and pending rows, and the composer. A
// threads-mode Bot chat shows its Bot page instead. The wallpaper and the system bars are the shell's.
import { blockedPartner, firstUnread, roomOfConversation, shownName } from "@nawah/client"
import { openSheet } from "../../app/ui.ts"
import { useRef } from "react"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { BotHeader } from "../bot/chat/Header.tsx"
import { NeedsYou } from "../bot/chat/NeedsYou.tsx"
import { BotThreadsPage } from "../bot/chat/Page.tsx"
import { botOfChat, isBotThreads } from "../bot/mode.ts"
import { Composer } from "./Composer.tsx"
import { ConversationHeader } from "./Header.tsx"
import { loadOlder, PAGE, useOpenConversation } from "./load.ts"
import { messageRows, shownMessages, useTailRows } from "./MessageList.tsx"
import { Scroller } from "./Scroller.tsx"
import { SelectBar, useSelected } from "./select.tsx"
import { PinCapsule } from "./pins/Pins.tsx"
import { FirstBar } from "../onboarding/FirstBar.tsx"
import { PostsList } from "../forum/Forum.tsx"
import { GroupStart, newGroupOf } from "../group/GroupStart.tsx"
import { AskClosed, AskComposer } from "../summaries/AskComposer.tsx"
import { usePrivateRows } from "../summaries/PrivateMessages.tsx"

/** In a Chat with someone I blocked, the composer gives way to this (Telegram). */
const BlockedBar = ({ personId, name }: { personId: string; name: string }) => (
  <div
    data-blocked-bar=""
    className="m-2 flex items-center justify-center gap-3 rounded-2xl border border-[var(--rule)] bg-[color-mix(in_srgb,var(--bg)_90%,transparent)] px-4 py-3 text-sm shadow-xs backdrop-blur-md"
  >
    <span className="text-[var(--muted)]">{t("blocked.you")}</span>
    <button
      type="button"
      className="font-semibold text-[var(--accent)] hover:underline"
      onClick={() => openSheet({ _tag: "ConfirmBlock", personId, name, block: false })}
    >
      {t("blocked.unblock")}
    </button>
  </div>
)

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
  const { box, closed } = store.followUps
  const asking = box?.conversationId === conversationId ? box : null
  const divider =
    unread && list
      ? // What arrives while I'm here isn't new to me: the count stays as it opened.
        firstUnread(
          list.filter((m) => m.seq <= unread.until),
          unread.seq,
          store.me?.person.id ?? null,
        )
      : null
  const own = usePrivateRows(
    store,
    conversationId,
    shownMessages(store, list ?? []),
    divider && unread ? { ...divider, readSeq: unread.seq } : null,
    // A full page, so there may be more above it.
    (list ?? []).length >= PAGE,
  )
  if (!view || !list)
    return (
      <div role="status" className="flex flex-1 items-center justify-center text-sm text-[var(--muted)]">
        {t("common.loading")}
      </div>
    )
  const bot = view.conversation.kind === "bot-chat" ? botOfChat(store, conversationId) : undefined
  if (isBotThreads(store, conversationId)) return <BotThreadsPage conversationId={conversationId} />
  // A forum shows its Posts in place of the message stream and the composer.
  if (roomOfConversation(store, conversationId)?.kind === "forum")
    return (
      <section aria-label={t("conversation")} className="glass-frame flex min-h-0 min-w-0 flex-1 flex-col">
        <ConversationHeader view={view} />
        <PostsList conversationId={conversationId} />
      </section>
    )
  const starting = newGroupOf(store, conversationId) !== null
  const blockedWith = blockedPartner(store, view.conversation.kind, view.members.people)
  const header = selected ? (
    <SelectBar list={selected} glass />
  ) : bot ? (
    <BotHeader bot={bot} conversationId={conversationId} rootId={null} />
  ) : (
    <ConversationHeader view={view} />
  )
  return (
    <section aria-label={t("conversation")} className="glass-frame flex min-h-0 min-w-0 flex-1 flex-col">
      {header}
      {bot ? <PinCapsule conversationId={conversationId} threadRootId={null} standalone /> : null}
      <Scroller
        glass
        keepScrollOn={selected !== null}
        label={t("body.messages")}
        listClassName="pt-4 pb-2"
        onTop={onTop}
        empty={
          list.length === 0 && !starting ? (
            <li className="px-6 py-16 text-center text-sm text-[var(--muted)]">
              <span className="rounded-md bg-[var(--bg)] px-3 py-1">{t("body.empty")}</span>
            </li>
          ) : null
        }
        rows={[
          ...messageRows(store, list, {
            conversationId,
            context: "main",
            unread: divider,
            above: own.above,
          }),
          ...own.end,
          ...tail,
          ...(starting
            ? [
                {
                  key: "start",
                  node: (
                    <li className="px-3">
                      <GroupStart conversationId={conversationId} />
                    </li>
                  ),
                },
              ]
            : []),
        ]}
      />
      {closed?.bot.conversationId === conversationId && !asking ? <AskClosed {...closed} /> : null}
      {asking ? (
        <AskComposer key={`${conversationId} ${asking.botId}`} bot={asking} />
      ) : blockedWith ? (
        <BlockedBar personId={blockedWith.person.id} name={shownName(blockedWith.person)} />
      ) : (
        <>
          {bot ? <NeedsYou bot={bot} conversationId={conversationId} /> : null}
          <FirstBar conversationId={conversationId} />
          <Composer conversationId={conversationId} threadRootId={null} />
        </>
      )}
    </section>
  )
}
