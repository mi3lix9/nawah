import type { NotifyLevel, NotifyReason } from "@nawah/contracts"
import { Effect } from "effect"
import type { SqlClient, Statement } from "effect/sql"
import { now } from "../util.ts"
import { mentionsByDefault } from "./MuteExceptionsService.ts"

// Who a message notifies (specs/bot-summaries/PUSH.md). The worker asks twice: when it makes the deliveries, and again
// at the moment of sending.

/** One mute of a person that covers the message, with what they let through it. */
interface Mute {
  readonly mentions: boolean
  readonly aboutMe: boolean
  readonly words: string
}

/** How one person stands to one message. */
export interface Standing {
  readonly messageId: string
  readonly personId: string
  readonly chatKind: string
  /** The Inbox item it made for them. */
  readonly inboxKind: "mention" | "reply" | null
  readonly mainFlow: boolean
  readonly following: boolean
  readonly read: boolean
  readonly dnd: boolean
  /** The mutes that hold now; empty: not muted. */
  readonly mutes: ReadonlyArray<Mute>
  /** What they chose for the chat; a Room's own, else its Group's. */
  readonly level: NotifyLevel
}

interface Row extends Omit<Standing, "mutes"> {
  readonly chatMuted: boolean
  readonly groupMuted: boolean
  readonly threadMuted: boolean
  readonly chatMentions: boolean | null
  readonly chatAboutMe: boolean | null
  readonly chatWords: string | null
  readonly groupMentions: boolean | null
  readonly groupAboutMe: boolean | null
  readonly groupWords: string | null
}

/** When a message became readable: a streamed Bot reply when it was finished. For a query with `messages m`. */
const AT = "COALESCE(m.finished_at, m.created_at)"

const isStrong = (sql: SqlClient.SqlClient) => sql`EXISTS (SELECT 1 FROM inbox_items i
  WHERE i.message_id = m.id AND i.person_id = p.member_id AND i.kind IN ('mention', 'reply') AND NOT i.pin)`

/**
 * Everyone who has a device and is in the conversation of the messages `which` picks, but their author and whoever
 * blocked them. Never a message that is deleted, still being written, or not something somebody said.
 *
 * Read means the mark passed the message after it could be read: a mark on a Bot reply that was still being written
 * saw an empty bubble, and the app sends no second one when the text is there.
 */
const select = Effect.fnUntraced(function* (sql: SqlClient.SqlClient, which: Statement.Fragment) {
  const t = yield* now
  const rows = yield* sql<Row>`
    SELECT m.id AS message_id, p.member_id AS person_id, c.kind AS chat_kind,
      (SELECT i.kind FROM inbox_items i WHERE i.message_id = m.id AND i.person_id = p.member_id
         AND i.kind IN ('mention', 'reply') AND NOT i.pin LIMIT 1) AS inbox_kind,
      (m.thread_root_id IS NULL OR m.also_sent_to_room) AS main_flow,
      EXISTS (SELECT 1 FROM thread_subscriptions ts
              WHERE ts.root_id = m.thread_root_id AND ts.member_id = p.member_id) AS following,
      (((m.thread_root_id IS NULL OR m.also_sent_to_room) AND p.last_read_seq >= m.seq
          AND (m.finished_at IS NULL OR p.read_at IS NULL OR p.read_at >= m.finished_at))
        OR EXISTS (SELECT 1 FROM thread_reads tr WHERE tr.root_id = m.thread_root_id AND tr.member_id = p.member_id
                     AND tr.read_seq >= m.seq
                     AND (m.finished_at IS NULL OR tr.read_at IS NULL OR tr.read_at >= m.finished_at))) AS read,
      (COALESCE(ps.dnd, false) AND COALESCE(ps.dnd_until > ${t}, true)) AS dnd,
      (COALESCE(mc.muted_until > ${t}, false) OR COALESCE(chm.muted_until > ${t}, false)) AS chat_muted,
      COALESCE(mg.muted_until > ${t}, false) AS group_muted,
      -- A reply also sent to the Room is the Room's message too, which a muted thread doesn't hold back.
      (NOT m.also_sent_to_room AND COALESCE(mt.muted_until > ${t}, false)) AS thread_muted,
      COALESCE(lc.level, lg.level, 'all') AS level,
      ec.mentions AS chat_mentions, ec.about_me AS chat_about_me, ec.words AS chat_words,
      eg.mentions AS group_mentions, eg.about_me AS group_about_me, eg.words AS group_words
    FROM messages m
    JOIN conversations c ON c.id = m.conversation_id
    JOIN participants p ON p.conversation_id = c.id AND p.member_id LIKE 'p\\_%' AND p.member_id <> m.author_id
    LEFT JOIN person_status ps ON ps.person_id = p.member_id
    LEFT JOIN chat_mutes mc ON mc.person_id = p.member_id AND mc.conversation_id = c.id
    LEFT JOIN chat_mutes mg ON mg.person_id = p.member_id AND mg.group_id = c.group_id
    LEFT JOIN thread_mutes mt ON mt.person_id = p.member_id AND mt.root_id = m.thread_root_id
    LEFT JOIN chat_levels lc ON lc.person_id = p.member_id AND lc.conversation_id = c.id
    LEFT JOIN chat_levels lg ON lg.person_id = p.member_id AND lg.group_id = c.group_id
    LEFT JOIN channel_members chm ON chm.member_id = p.member_id AND chm.channel_id = c.channel_id
    LEFT JOIN mute_exceptions ec ON ec.person_id = p.member_id AND ec.conversation_id = c.id
    LEFT JOIN mute_exceptions eg ON eg.person_id = p.member_id AND eg.group_id = c.group_id
    WHERE m.deleted_at IS NULL AND NOT m.streaming AND m.kind IN ('text', 'bot-reply', 'bot-html')
      AND EXISTS (SELECT 1 FROM push_devices d WHERE d.person_id = p.member_id)
      AND NOT EXISTS (SELECT 1 FROM push_settings s WHERE s.person_id = p.member_id AND NOT s.enabled)
      AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.person_id = p.member_id AND b.blocked_id = m.author_id)
      AND NOT EXISTS (SELECT 1 FROM message_hides mh WHERE mh.member_id = p.member_id AND mh.message_id = m.id)
      AND NOT EXISTS (SELECT 1 FROM withheld wh WHERE wh.item_id = m.id)
      AND ${which}`
  return rows.map((r): Standing => {
    const mutes: Array<Mute> = []
    // A Room and its threads have no exceptions of their own: the Group's hold for them.
    if (r.chatMuted || r.threadMuted)
      mutes.push({
        mentions: r.chatMentions ?? r.groupMentions ?? mentionsByDefault(r.chatKind),
        aboutMe: r.chatAboutMe ?? r.groupAboutMe ?? false,
        words: r.chatWords ?? r.groupWords ?? "",
      })
    if (r.groupMuted)
      mutes.push({
        mentions: r.groupMentions ?? mentionsByDefault("group"),
        aboutMe: r.groupAboutMe ?? false,
        words: r.groupWords ?? "",
      })
    return {
      messageId: r.messageId,
      personId: r.personId,
      chatKind: r.chatKind,
      inboxKind: r.inboxKind,
      mainFlow: r.mainFlow,
      following: r.following,
      read: r.read,
      dnd: r.dnd,
      mutes,
      level: r.level,
    }
  })
})

/** Everyone one message may notify, or one of them. */
export const standings = (sql: SqlClient.SqlClient, messageId: string, personId: string | null) =>
  select(sql, personId === null ? sql`m.id = ${messageId}` : sql`m.id = ${messageId} AND p.member_id = ${personId}`)

/**
 * How one person stands to the messages a waiting notification covers, best first: a mention or reply before a plain
 * message, then the newest. `oldest`: older ones are no news any more.
 */
export const covered = (
  sql: SqlClient.SqlClient,
  personId: string,
  messageIds: ReadonlyArray<string>,
  oldest: number,
) =>
  messageIds.length === 0
    ? Effect.succeed([] as Array<Standing>)
    : select(
        sql,
        sql`${sql.in("m.id", messageIds)} AND ${sql.unsafe(AT)} >= ${oldest} AND p.member_id = ${personId}
          ORDER BY ${isStrong(sql)} DESC, ${sql.unsafe(AT)} DESC, m.seq DESC`,
      )

/** Why this message itself notifies them now, without any AI; null: it doesn't. */
export const reasonFor = (s: Standing): "message" | "mention" | "reply" | null => {
  if (s.read || s.dnd || s.level === "nothing") return null
  if (s.inboxKind !== null) return s.mutes.every((m) => m.mentions) ? s.inboxKind : null
  if (s.mutes.length > 0 || s.level === "mentions") return null
  if (s.chatKind === "chat" || s.chatKind === "bot-chat") return "message"
  return s.chatKind === "room" && (s.mainFlow || s.following) ? "message" : null
}

/**
 * May a reading's finding notify them now? Only through a mute, and not about what already notified them. They asked for
 * it by name, so the level `mentions` lets it pass; `nothing` doesn't.
 */
export const readingPasses = (s: Standing, reason: Extract<NotifyReason, "about-me" | "words">): boolean =>
  !s.read &&
  !s.dnd &&
  s.level !== "nothing" &&
  s.mutes.length > 0 &&
  reasonFor(s) === null &&
  s.mutes.every((m) => (reason === "about-me" ? m.aboutMe : m.words !== ""))
