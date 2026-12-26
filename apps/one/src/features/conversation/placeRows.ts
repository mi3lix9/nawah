// What stands in a list and in what order: days, the "N new messages" line, what only I see, the messages. Pure.
import { sameDay, sameId } from "@nawah/client"
import type { Message } from "@nawah/contracts"

export interface Places<R> {
  readonly me: string | null
  readonly unread?: { readonly messageId: string; readonly count: number } | null
  /** Up to where I had read when I opened the chat. */
  readonly readSeq?: number
  /** What stands just above the list (a Thread's first message). */
  readonly after?: Message
  /** messageId → rows right above that message, its unread line among them (what only I see). They end its run. */
  readonly above?: ReadonlyMap<string, ReadonlyArray<R>>
}

export type Placed<R> =
  | { readonly kind: "day"; readonly key: string; readonly at: number }
  | { readonly kind: "unread"; readonly key: string; readonly count: number }
  | { readonly kind: "above"; readonly row: R }
  | {
      readonly kind: "message"
      readonly message: Message
      /** Right above and right below, with nothing between them. */
      readonly previous: Message | null
      readonly next: Message | null
      readonly newest: boolean
      /** Somebody else's, and new since I opened the chat. */
      readonly fresh: boolean
    }

export const placeRows = <R>(shown: ReadonlyArray<Message>, o: Places<R>): Array<Placed<R>> => {
  const before = (i: number) => shown[i - 1] ?? (i === 0 ? o.after : undefined)
  const newDay = (i: number) => {
    const b = before(i)
    return b === undefined || !sameDay(b.createdAt, shown[i]!.createdAt)
  }
  const breaks = (i: number) => {
    const { id } = shown[i]!
    return newDay(i) || o.unread?.messageId === id || o.above?.has(id) === true
  }
  return shown.flatMap((m, i) => {
    const rows: Array<Placed<R>> = []
    // Named after its first message: when an older page brings the day's start, this line goes and another one comes,
    // and the list never takes it for the row to hold still.
    if (newDay(i)) rows.push({ kind: "day", key: `day-${m.id}`, at: m.createdAt })
    const above = o.above?.get(m.id)
    if (above) rows.push(...above.map((row) => ({ kind: "above" as const, row })))
    else if (o.unread?.messageId === m.id) rows.push({ kind: "unread", key: "unread", count: o.unread.count })
    rows.push({
      kind: "message",
      message: m,
      previous: breaks(i) ? null : (before(i) ?? null),
      next: i + 1 < shown.length && !breaks(i + 1) ? shown[i + 1]! : null,
      newest: i === shown.length - 1,
      fresh: o.readSeq !== undefined && m.seq > o.readSeq && !sameId(m.authorId, o.me),
    })
    return rows
  })
}
