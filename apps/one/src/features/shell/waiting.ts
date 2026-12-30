// What waits for me: my Bots' open Approvals, then what the Inbox holds unread. One list for the card over the chats and
// for the Inbox itself. Pure.
import { sameId, shownInbox, type Store } from "@nawah/client"
import type { Approval, InboxItem } from "@nawah/contracts"

export type Waiting =
  | { readonly _tag: "approval"; readonly id: string; readonly at: number; readonly approval: Approval }
  | { readonly _tag: "item"; readonly id: string; readonly at: number; readonly item: InboxItem }

/** Everything the Inbox shows, newest first, Approvals on top: they stop a Bot's work. */
export const inboxOf = (store: Store): ReadonlyArray<Waiting> => {
  const approvals = Object.values(store.approvals)
    .filter((a) => a.state === "pending" && store.bots.some((b) => sameId(b.bot.id, a.botId)))
    .map((approval) => ({ _tag: "approval" as const, id: approval.id as string, at: approval.createdAt, approval }))
  const items = shownInbox(store)
    // An Approval's own notice says it a second time, and stays after it is answered.
    .filter((i) => i.kind !== "approval")
    .map((item) => ({ _tag: "item" as const, id: item.id as string, at: item.createdAt, item }))
  const newest = (a: Waiting, b: Waiting) => b.at - a.at
  return [...approvals.sort(newest), ...items.sort(newest)]
}

export interface Needs {
  readonly approvals: number
  readonly mentions: number
  readonly others: number
  readonly all: number
}

/** The counts on the card: what is still open. */
export const needsOf = (store: Store): Needs => {
  const open = inboxOf(store).filter((w) => w._tag === "approval" || w.item.readAt === null)
  const approvals = open.filter((w) => w._tag === "approval").length
  const mentions = open.filter(
    (w) => w._tag === "item" && w.item.kind === "mention" && !w.item.pin && w.item.notice === null,
  ).length
  return { approvals, mentions, others: open.length - approvals - mentions, all: open.length }
}

export const unreadItems = (store: Store) =>
  shownInbox(store)
    .filter((i) => i.readAt === null)
    .map((i) => i.id)

/** Marks these read here; the server is told by the caller. */
export const readItems = (store: Store, ids: ReadonlyArray<string>, now: number): Store => ({
  ...store,
  inbox: store.inbox.map((i) => (i.readAt === null && ids.includes(i.id) ? { ...i, readAt: now as never } : i)),
})
