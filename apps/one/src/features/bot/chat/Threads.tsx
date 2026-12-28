// The Threads of a Bot, in the side pane: New Thread, a search, and each Thread with what it does now and a menu of its
// own. The ones that wait for me say so.
import { rowTime } from "@nawah/client"
import { useMemo } from "react"
import { closeSide } from "../../../app/nav.ts"
import { threadName } from "../../../app/select.ts"
import { useShell } from "../../../app/shellContext.ts"
import { setUi, useUi } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { Button, cn, Empty, Icon, IconButton, SearchPill, SkeletonRows, KeepLive } from "../../../ui/index.ts"
import { pressRow, ringInside } from "../../../ui/press.ts"
import { ThreadContextMenu, ThreadMenuButton } from "../../thread/threads.tsx"
import { loadThreads } from "../../thread/actions.ts"
import { useLoad } from "../../agents/data.ts"
import { NextRow } from "../../agents/NextRow.tsx"
import { botOfChat, botThreadRows, type ThreadState } from "../mode.ts"
import { NoRows } from "../settings/parts.tsx"
import { Live } from "../turn/Turn.tsx"
import { useNewThread, useOpenBotThread } from "./Header.tsx"
import { useWindowed } from "./windowed.ts"

const STATE: Record<Exclude<ThreadState, null>, "turn.waitsOk" | "botChat.working" | "botChat.waiting"> = {
  "needs-you": "turn.waitsOk",
  working: "botChat.working",
  waiting: "botChat.waiting",
}

export const BotThreadsPanel = ({ conversationId }: { conversationId: string }) => {
  const { store } = useSessionState()
  const { single } = useShell()
  const query = useUi((u) => u.botThreadsQuery)
  const current = useUi((u) => u.threadRootId)
  const open = useOpenBotThread()
  const startNew = useNewThread(conversationId)
  const b = botOfChat(store, conversationId)
  const rows = useMemo(() => botThreadRows(store, conversationId, query), [store, conversationId, query])
  const { shown, more } = useWindowed(rows.length, `${conversationId} ${query}`)
  // The page loads it with the chat; here again, when that failed.
  const known = store.threadLists[conversationId] !== undefined
  const load = useLoad(known ? null : conversationId, (session, id) => loadThreads(session, id, false))
  if (!b) return null
  const loaded = known || rows.length > 0
  const now = Date.now()
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex min-h-bar shrink-0 items-center gap-1 px-2 pt-1">
        <IconButton
          label={t(single ? "common.back" : "common.close")}
          icon={single ? "back" : "close"}
          onClick={closeSide}
        />
        <h2 className="m-0 min-w-0 flex-1 truncate text-heading font-bold">
          {t("botChat.threadsOf", { name: iso(b.bot.displayName) })}
        </h2>
      </header>
      <div className="flex shrink-0 flex-col gap-2 px-3 pb-2">
        <Button variant="main" wide onClick={startNew}>
          <Icon name="plus" size={20} />
          {t("chat.new")}
        </Button>
        <SearchPill label={t("threads.search")} value={query} onChange={(v) => setUi({ botThreadsQuery: v })} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4" onScroll={more}>
        <KeepLive />
        {!known && load.error ? <NoRows load={load} empty="" /> : null}
        {!loaded ? (
          load.error ? null : (
            <SkeletonRows rows={6} />
          )
        ) : rows.length === 0 ? (
          query.trim() === "" ? (
            <Empty icon="thread" title={t("chat.none")} text={t("chat.noneSub", { bot: iso(b.bot.displayName) })} />
          ) : (
            <Empty icon="search" title={t("threads.noMatch", { query: query.trim() })} />
          )
        ) : (
          <ul aria-label={t("threads.title")} className="m-0 flex list-none flex-col p-0">
            {rows.slice(0, shown).map(({ root, state }) => {
              const on = current === root.id
              const unread = store.threadUnread[root.id] === true
              const words = state ? t(STATE[state]) : t("replies.count", { count: root.replyCount })
              const button = (
                <button
                  type="button"
                  aria-current={on ? "true" : undefined}
                  className={cn(
                    "flex min-h-row w-full flex-col justify-center gap-0.5 rounded-control px-3 py-2 text-start",
                    pressRow,
                    ringInside,
                  )}
                  onClick={() => open(root.id)}
                >
                  <span className="flex w-full items-center gap-2">
                    <span
                      dir="auto"
                      className={cn("min-w-0 flex-1 truncate text-name", unread ? "font-bold" : "font-semibold")}
                    >
                      {threadName(root) || t("title.thread")}
                    </span>
                    {unread ? <span className="sr-only">{t("common.unread")}</span> : null}
                    <time
                      className={cn(
                        "shrink-0 text-aside",
                        unread ? "font-semibold text-accent-text" : on ? "text-ink-2" : "text-muted",
                      )}
                    >
                      {rowTime(root.lastReplyAt ?? root.createdAt, now)}
                    </time>
                  </span>
                  <span
                    className={cn(
                      "flex w-full items-center gap-1.5 text-sub",
                      state === "needs-you" ? "font-medium text-warn" : on ? "text-ink-2" : "text-muted",
                    )}
                  >
                    {state === "working" ? (
                      <Live />
                    ) : state === "needs-you" ? (
                      <Icon name="shield" size={16} />
                    ) : state === "waiting" ? (
                      <Icon name="clock" size={16} />
                    ) : null}
                    <span className="min-w-0 flex-1 truncate">{words}</span>
                    {unread ? <span aria-hidden="true" className="h-2.5 w-2.5 rounded-pill bg-accent" /> : null}
                  </span>
                </button>
              )
              return (
                <li key={root.id} className={cn("flex items-center rounded-control", on && "bg-selected")}>
                  {/* A message the Bot hasn't answered yet isn't a Thread: nothing to rename or delete. */}
                  {root.lastReplyAt === null ? (
                    button
                  ) : (
                    <>
                      <ThreadContextMenu root={root} className="min-w-0 flex-1">
                        {button}
                      </ThreadContextMenu>
                      <ThreadMenuButton root={root} />
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
      <div className="shrink-0 border-t border-glass-border empty:hidden">
        <NextRow bot={b.bot} />
      </div>
    </div>
  )
}
