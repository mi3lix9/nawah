// What a list shows, what of it has been on screen, and how far that reads it. Pure.
import { approvalClosed, deletedGone, type Store } from "@nawah/client"
import type { Message } from "@nawah/contracts"

/** What a list shows: no closed approvals, no Bot steps (they fold under their reply), nothing deleted. */
export const shownMessages = (store: Store, list: ReadonlyArray<Message>, gone: ReadonlyArray<string>) =>
  list.filter((m) => !approvalClosed(store, m) && m.kind !== "bot-step" && !deletedGone(m) && !gone.includes(m.id))

/** A Thread's first message, as it stands while its delete waits for Undo: it holds the Thread, so its words go, not it. */
export const shownRoot = (root: Message, gone: ReadonlyArray<string>): Message =>
  gone.includes(root.id) && root.deletedAt === null
    ? {
        ...root,
        body: "",
        content: null,
        linkPreview: null,
        stickers: [],
        mentions: [],
        reactions: [],
        replyTo: null,
        threadTitle: null,
        deletedAt: root.createdAt,
      }
    : root

export interface Place {
  readonly y: number
  readonly height: number
}

/** The newest message (its `seq`) that shows between `from` and `to`: most of it, or half the screen of a long one. 0: none.
 *  Looks at no more of them than it must: `place` measures. */
export const newestOnScreen = <E>(
  drawn: ReadonlyArray<{ readonly row: { readonly seq?: number }; readonly el: E }>,
  place: (el: E) => Place,
  from: number,
  to: number,
) => {
  for (const { row, el } of [...drawn].sort((a, b) => (b.row.seq ?? 0) - (a.row.seq ?? 0))) {
    if (row.seq === undefined) return 0
    const { y, height } = place(el)
    const shown = Math.min(y + height, to) - Math.max(y, from)
    if (shown > 0 && shown >= Math.min(height * 0.6, (to - from) * 0.5)) return row.seq
  }
  return 0
}

/** How far a list is read with `newest` on screen: what comes right after it and has no row of its own (a Bot's steps, a
 *  closed Approval) is passed with it. 0: nothing that shows has been on screen yet. */
export const readTo = (list: ReadonlyArray<Message>, newest: number, shows: (m: Message) => boolean) => {
  if (newest === 0 && list.some(shows)) return 0
  const next = list.findIndex((m) => m.seq > newest && shows(m))
  return next < 0 ? Math.max(newest, list.at(-1)?.seq ?? 0) : Math.max(newest, list[next - 1]?.seq ?? 0)
}
