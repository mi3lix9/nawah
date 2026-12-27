// What a chat holds, sorted for looking through: under this week and then its months. Pure.
import { findLinks, type Media, type Message, type SharedKind } from "@nawah/contracts"

export interface SharedPhoto {
  readonly m: Message
  readonly media: Media
}
export type SharedRow =
  | { readonly _tag: "heading"; readonly key: string; readonly at: number | null }
  | { readonly _tag: "photos"; readonly key: string; readonly photos: ReadonlyArray<SharedPhoto> }
  | { readonly _tag: "message"; readonly key: string; readonly m: Message }
  | { readonly _tag: "link"; readonly key: string; readonly m: Message; readonly url: string }

const WEEK = 7 * 86_400_000

/** Which heading a message goes under: null is this week. */
const monthOf = (at: number, now: number): number | null => {
  if (now - at < WEEK) return null
  const d = new Date(at)
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime()
}

/** `list` newest first, as the server gives it; `across`: photos in a row. */
export const sharedRows = (
  kind: SharedKind,
  list: ReadonlyArray<Message>,
  across: number,
  now: number,
): ReadonlyArray<SharedRow> => {
  const rows: Array<SharedRow> = []
  let under: number | null | undefined
  let line: Array<SharedPhoto> = []
  const flush = () => {
    if (line.length) rows.push({ _tag: "photos", key: `${line[0]!.m.id}:${line[0]!.media.id}`, photos: line })
    line = []
  }
  for (const m of list) {
    const month = monthOf(m.createdAt, now)
    if (month !== under) {
      flush()
      under = month
      rows.push({ _tag: "heading", key: `h:${month}`, at: month })
    }
    if (kind === "links") {
      for (const [i, url] of findLinks(m.body).entries()) rows.push({ _tag: "link", key: `${m.id}:${i}`, m, url })
    } else if (kind === "photos") {
      for (const media of m.content?._tag === "media" ? m.content.items : []) {
        line.push({ m, media })
        if (line.length === across) flush()
      }
    } else rows.push({ _tag: "message", key: m.id, m })
  }
  flush()
  return rows
}
