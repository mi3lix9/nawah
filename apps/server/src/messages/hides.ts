import { GROUP_EVENT_REF, type Message } from "@nawah/contracts"
import { Effect } from "effect"
import type { SqlClient } from "effect/sql"
import { notWithheld, withheldAmong } from "../reports/withheld.ts"

// "Delete only for me" (`message_hides`): what every read for one person leaves out, and how a message that points at a
// hidden one looks to them.

/** `m` isn't hidden for `me`, by them or by a report. For a query with `messages m`. */
export const notHidden = (sql: SqlClient.SqlClient, me: string) =>
  sql`(NOT EXISTS (SELECT 1 FROM message_hides mh WHERE mh.member_id = ${me} AND mh.message_id = m.id)
    AND ${notWithheld(sql, sql`m.id`, sql`m.author_id`, me)})`

/** The main flow of `conversations c` has something unread for `participants p`, other than what they hid. */
export const unreadMain = (sql: SqlClient.SqlClient) => sql`(c.last_main_seq > p.last_read_seq AND (
  NOT EXISTS (SELECT 1 FROM message_hides mh WHERE mh.member_id = p.member_id AND mh.conversation_id = c.id
                AND mh.seq > p.last_read_seq AND mh.main_flow)
  OR EXISTS (SELECT 1 FROM messages um WHERE um.conversation_id = c.id AND um.seq > p.last_read_seq
               AND (um.thread_root_id IS NULL OR um.also_sent_to_room) AND um.ref IS DISTINCT FROM ${GROUP_EVENT_REF}
               AND NOT EXISTS (SELECT 1 FROM message_hides mh WHERE mh.member_id = p.member_id AND mh.message_id = um.id))))`

/** The Thread of root `m` has replies past `readSeq`, other than the ones `me` hid. */
export const unreadThread = (
  sql: SqlClient.SqlClient,
  me: string,
) => sql`(m.last_reply_seq > COALESCE(tr.read_seq, 0) AND (
  NOT EXISTS (SELECT 1 FROM message_hides mh WHERE mh.thread_root_id = m.id AND mh.member_id = ${me}
                AND mh.seq > COALESCE(tr.read_seq, 0))
  OR EXISTS (SELECT 1 FROM messages um WHERE um.thread_root_id = m.id AND um.seq > COALESCE(tr.read_seq, 0)
               AND um.ref IS DISTINCT FROM ${GROUP_EVENT_REF}
               AND NOT EXISTS (SELECT 1 FROM message_hides mh WHERE mh.member_id = ${me} AND mh.message_id = um.id))))`

/** A hidden message as its person's own devices get it: nothing left of it, and deleted for an app that doesn't know `hidden`. */
export const tombstone = (m: Message, at: number): Message => ({
  ...m,
  hidden: true,
  kind: "text",
  ref: null,
  body: "",
  replyTo: null,
  forwardedFrom: null,
  forwardedFromName: null,
  content: null,
  linkPreview: null,
  pageImages: [],
  story: null,
  mentions: [],
  stickers: [],
  reactions: [],
  replyCount: 0,
  lastReplyAt: null,
  threadTitle: null,
  tags: [],
  signature: null,
  streaming: false,
  deletedAt: at,
  pinnedAt: null,
  pinnedBy: null,
})

const pinnedEvent = (m: Message): { readonly message: string } | null => {
  if (m.kind !== "system" || m.ref !== GROUP_EVENT_REF || m.body === "") return null
  const event = JSON.parse(m.body) as { readonly type?: string; readonly message?: string }
  return event.type === "pinned" && typeof event.message === "string" ? { ...event, message: event.message } : null
}

/** The other messages `m` shows words of: the one it quotes, and the one a pin notice is about. */
const shownIn = (m: Message): Array<string> => {
  const pinned = pinnedEvent(m)
  return [...(m.replyTo ? [m.replyTo.id as string] : []), ...(pinned ? [pinned.message] : [])]
}

/** What one person hid that touches some messages: hidden ids, and hidden replies per Thread root. */
interface Hidden {
  readonly ids: Set<string>
  readonly replies: Map<string, number>
}

/** `m` without the words and the replies its reader hid. */
const without = (m: Message, hidden: Hidden): Message => {
  const pinned = pinnedEvent(m)
  return {
    ...m,
    ...(m.replyTo && hidden.ids.has(m.replyTo.id) ? { replyTo: { ...m.replyTo, excerpt: "", deleted: true } } : {}),
    ...(pinned && hidden.ids.has(pinned.message) ? { body: JSON.stringify({ ...pinned, excerpt: "" }) } : {}),
    replyCount: Math.max(0, m.replyCount - (hidden.replies.get(m.id) ?? 0)),
  }
}

/** Per person, what they hid of these messages: `ids` themselves, and the counted replies of the Threads they start. */
const hiddenOf = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  ids: ReadonlyArray<string>,
  roots: ReadonlyArray<string>,
  person: string | null,
) {
  const mine = person === null ? sql`` : sql`AND mh.member_id = ${person}`
  const direct =
    ids.length === 0
      ? []
      : yield* sql<{ memberId: string; messageId: string }>`
          SELECT mh.member_id, mh.message_id FROM message_hides mh WHERE ${sql.in("mh.message_id", ids)} ${mine}`
  // Counted as `reply_count` counts: not the deleted ones, not notices.
  const replies =
    roots.length === 0
      ? []
      : yield* sql<{ memberId: string; rootId: string; n: number }>`
          SELECT mh.member_id, mh.thread_root_id AS root_id, count(*)::int AS n
          FROM message_hides mh JOIN messages r ON r.id = mh.message_id
          WHERE ${sql.in("mh.thread_root_id", roots)} ${mine} AND r.deleted_at IS NULL
            AND r.ref IS DISTINCT FROM ${GROUP_EVENT_REF}
          GROUP BY 1, 2`
  const out = new Map<string, Hidden>()
  const of = (memberId: string) => {
    const found = out.get(memberId) ?? { ids: new Set<string>(), replies: new Map<string, number>() }
    out.set(memberId, found)
    return found
  }
  for (const r of direct) of(r.memberId).ids.add(r.messageId)
  for (const r of replies) of(r.memberId).replies.set(r.rootId, r.n)
  return out
})

/** Messages already picked for `viewer`, without the words and counts of what they hid. */
export const withoutHidden = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  viewer: string,
  messages: ReadonlyArray<Message>,
) {
  const roots = messages.flatMap((m) => (m.replyCount > 0 ? [m.id as string] : []))
  const hidden = (yield* hiddenOf(sql, [...new Set(messages.flatMap(shownIn))], roots, viewer)).get(viewer)
  return hidden ? messages.map((m) => without(m, hidden)) : [...messages]
})

/** The same for a Channel's posts and comments, which people hide only by reporting them, and for a Bot. */
export const withoutWithheld = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  viewer: string,
  messages: ReadonlyArray<Message>,
  authors: ReadonlyArray<string>,
) {
  const withheld = yield* withheldAmong(sql, [...new Set(messages.flatMap((m) => [m.id as string, ...shownIn(m)]))])
  if (withheld.size === 0) return [...messages]
  return messages.map((m, i) =>
    withheld.has(m.id) && authors[i] !== viewer
      ? tombstone(m, m.createdAt)
      : m.replyTo?.authorId === viewer
        ? m
        : without(m, { ids: withheld, replies: new Map() }),
  )
})

/** Who of `persons` still gets a change of `m`, and as what: nothing for whoever hid it. Almost always one group. */
export const perViewer = Effect.fnUntraced(function* <P extends string>(
  sql: SqlClient.SqlClient,
  persons: ReadonlyArray<P>,
  message: Message,
) {
  const withheld = yield* withheldAmong(sql, [message.id, ...shownIn(message)])
  if (withheld.has(message.id)) return [{ persons: persons.filter((p) => p === (message.authorId as string)), message }]
  const m = withheld.size > 0 ? without(message, { ids: withheld, replies: new Map() }) : message
  const hidden = yield* hiddenOf(sql, [m.id, ...shownIn(m)], m.replyCount > 0 ? [m.id] : [], null)
  if (hidden.size === 0) return [{ persons, message: m }]
  return [
    { persons: persons.filter((p) => !hidden.has(p)), message: m },
    ...persons.flatMap((p) => {
      const mine = hidden.get(p)
      return mine && !mine.ids.has(m.id) ? [{ persons: [p], message: without(m, mine) }] : []
    }),
  ]
})
