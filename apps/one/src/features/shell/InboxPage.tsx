// The Inbox: everything that waits for me. An Approval is answered right here; a mention or a reply opens where it was
// said, and is read then.
import { directory, inboxVerbKey, noticeOpens, noticeWords, rowTime, whoOf } from "@nawah/client"
import type { Approval, InboxItem } from "@nawah/contracts"
import { conversationHref, goHome, groupHref, navigate, reportHref, settingsHref, withSide } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Badge, Button, Empty, Failed, Icon, SkeletonRows, useToast, KeepLive } from "../../ui/index.ts"
import { HeldCard } from "../bot/turn/Held.tsx"
import { revealMessage } from "../conversation/reveal"
import { BackPill, TopBar } from "../conversation/topbar.tsx"
import { WhoAvatar } from "./avatars.tsx"
import { SearchButton } from "./SearchButton.tsx"
import { placeOf } from "./find.ts"
import { inboxOf, readItems, unreadItems } from "./waiting.ts"

/** Marks these read here at once, then on the server; a failure leaves them unread there, and says so. */
const useReadItems = () => {
  const session = useSession()
  const toast = useToast()
  return (ids: ReadonlyArray<string>) => {
    if (ids.length === 0) return
    session.update((s) => readItems(s, ids, Date.now()))
    session.call("inbox.markRead", { ids: ids as never }).catch((e: Error) => toast(e.message))
  }
}

const card = "flex w-full flex-col gap-1 rounded-card bg-bubble p-3 text-start text-bubble-ink shadow-(--glass-shadow)"

const ApprovalItem = ({ approval }: { approval: Approval }) => {
  const { store } = useSessionState()
  const who = whoOf(directory(store), approval.botId)
  const said = store.messages[approval.conversationId]?.find((m) => m.ref === approval.id)
  const place = placeOf(store, approval.conversationId).name
  return (
    <li className="flex flex-col gap-1">
      <div className={`${card} flex-row! items-center gap-3!`}>
        <WhoAvatar who={who} size={40} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span dir="auto" className="block truncate text-body font-bold">
            {who.name}
          </span>
          <span className="text-meta text-muted">
            {[place ? t("need.in", { place }) : null, rowTime(approval.createdAt, Date.now())]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
        <Button
          variant="ghost"
          className="text-accent-text"
          onClick={() => {
            void navigate(conversationHref(approval.conversationId))
            if (said) void revealMessage(said.id, "main")
          }}
        >
          {t("need.open")}
        </Button>
      </div>
      <HeldCard
        m={
          said ?? {
            id: approval.id as never,
            ref: approval.id,
            authorId: approval.botId as never,
            conversationId: approval.conversationId,
            createdAt: approval.createdAt,
            body: "",
            deciderId: null,
          }
        }
        store={store}
      />
    </li>
  )
}

/** A word from the server about a report or a decision: nobody's face, and where it is explained. */
const Notice = ({ item }: { item: InboxItem }) => {
  const read = useReadItems()
  const fresh = item.readAt === null
  const to = noticeOpens(item)
  const open = () => {
    if (fresh) read([item.id])
    if (to === "mine") void navigate(settingsHref("decisions"))
    if (to === "reports") void navigate(item.caseId ? reportHref(item.caseId) : settingsHref("reports"))
  }
  return (
    <li>
      <button type="button" data-notice={item.notice} className={`${card} flex-row! gap-3!`} onClick={open}>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-pill bg-accent-soft text-accent-text">
          <Icon name={to === "reports" ? "flag" : "shield"} size={22} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-start gap-x-2">
            <b className="min-w-0 flex-1 text-body font-bold">{t("report.n.from")}</b>
            <span className="flex shrink-0 items-start gap-2">
              <span className="pt-0.5 text-meta text-muted">{rowTime(item.createdAt, Date.now())}</span>
              <Badge shown={fresh} dot label={t("common.unread")} place="mt-2" />
            </span>
          </span>
          <span className="text-body wrap-anywhere">{noticeWords(item)}</span>
        </span>
      </button>
    </li>
  )
}

const Item = ({ item }: { item: InboxItem }) => {
  const { store } = useSessionState()
  const read = useReadItems()
  const who = whoOf(directory(store), item.actorId)
  const fresh = item.readAt === null
  const place = item.conversationId ? placeOf(store, item.conversationId).name : ""
  const open = () => {
    if (fresh) read([item.id])
    if (item.kind === "bot-request") {
      const bot = store.botRequests.find((r) => r.id === item.requestId)?.botId ?? store.bots[0]?.bot.id
      if (bot) openSheet({ _tag: "BotSettings", botId: bot, tab: "people" })
      return
    }
    if (item.conversationId === null) return void (item.groupId ? navigate(groupHref(item.groupId)) : undefined)
    const said = store.messages[item.conversationId]?.find((m) => m.id === item.messageId)
    const root = said?.threadRootId ?? null
    void navigate(
      withSide(
        conversationHref(item.conversationId),
        root === null || said?.alsoSentToRoom ? null : { _tag: "thread", rootId: root, pins: false },
      ),
    )
    if (item.messageId) void revealMessage(item.messageId, root === null ? "main" : "thread")
  }
  return (
    <li>
      <button type="button" className={`${card} flex-row! gap-3!`} onClick={open}>
        <WhoAvatar who={who} size={40} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex flex-wrap items-start gap-x-2">
            <span className="min-w-0 flex-[1_1_9rem] text-body">
              <span dir="auto" className="font-bold">
                {who.name}
              </span>{" "}
              <span className="text-ink-2">
                {t(inboxVerbKey(item))}
                {place ? ` · ${t("need.in", { place })}` : ""}
              </span>
            </span>
            <span className="flex shrink-0 items-start gap-2">
              <span className="pt-0.5 text-meta text-muted">{rowTime(item.createdAt, Date.now())}</span>
              <Badge shown={fresh} dot label={t("common.unread")} place="mt-2" />
            </span>
          </span>
          <span dir="auto" className="line-clamp-3 text-body wrap-anywhere">
            {item.preview}
          </span>
        </span>
      </button>
    </li>
  )
}

export const InboxPage = () => {
  const session = useSession()
  const { store, chats } = useSessionState()
  const read = useReadItems()
  const all = inboxOf(store)
  const unread = unreadItems(store)
  return (
    <>
      <TopBar
        back={<BackPill />}
        title={<h1 className="m-0 min-w-0 flex-1 truncate ps-4 text-head font-semibold">{t("tabs.inbox")}</h1>}
        actions={
          <>
            <SearchButton />
            {unread.length === 0 ? null : (
              <Button variant="ghost" className="px-2 text-choice text-accent-text" onClick={() => read(unread)}>
                {t("inbox.markAllRead")}
              </Button>
            )}
          </>
        }
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pt-2 pb-6">
        <KeepLive />
        {chats === "loading" ? (
          <div className="mx-auto w-full max-w-column rounded-card bg-pane">
            <SkeletonRows rows={4} photo />
          </div>
        ) : chats === "failed" ? (
          <div className="glass my-auto max-w-full self-center rounded-sheet">
            <Failed title={t("need.failed")} onRetry={session.reload} />
          </div>
        ) : all.length === 0 ? (
          <div className="glass my-auto max-w-full self-center rounded-sheet">
            <Empty
              icon="bell"
              title={t("need.emptyTitle")}
              text={t("need.emptyText")}
              action={
                <Button variant="main" onClick={goHome}>
                  {t("common.backToChats")}
                </Button>
              }
            />
          </div>
        ) : (
          <ul className="mx-auto flex w-full max-w-column shrink-0 list-none flex-col gap-2.5 p-0">
            {all.map((w) =>
              w._tag === "approval" ? (
                <ApprovalItem key={w.id} approval={w.approval} />
              ) : w.item.notice !== null ? (
                <Notice key={w.id} item={w.item} />
              ) : (
                <Item key={w.id} item={w.item} />
              ),
            )}
          </ul>
        )}
      </div>
    </>
  )
}
