import {
  aiCompanyOf,
  type BotId,
  DELETED_HANDLE,
  DELETED_NAME,
  GROUP_EVENT_REF,
  type GroupId,
  type Mention,
  type Mentioned,
  type PersonId,
  unname,
} from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient, type Statement } from "effect/sql"
import { Bot } from "../bots/Bot.ts"
import { BotService } from "../bots/BotService.ts"
import { makeSettleBots } from "../bots/settle.ts"
import { eraseConversation } from "../conversations/erase.ts"
import { purgeGroup } from "../groups/GroupPurger.ts"
import { accountPhotoKey, PhotoStore } from "../groups/PhotoStore.ts"
import { eraseFilesOf } from "../media/erase.ts"
import { dropMessageFiles } from "../media/trash.ts"
import { emptyTrash } from "../messages/MessagePruner.ts"
import { dropPins } from "../messages/pins.ts"
import { now } from "../util.ts"

// What is left to erase once the account is gone (`AccountDeletion`). Every step finds its own work and can run again,
// so a round that was cut off is simply repeated. Transactions are short; each locks conversations, then messages, then
// files, as everything that deletes does.

/** Messages, files or conversations in one transaction. */
const BATCH = 500
/** Rows of the smaller tables in one statement. */
const ROWS = 5000

export interface Gone {
  readonly personId: PersonId
  /** What they were called, to find it in what others wrote. */
  readonly handle: string
  readonly displayName: string
}

/** Stops what a Bot is doing there. One that doesn't answer holds nothing up: its turns go with the rows. */
const stop = <E, R>(what: Effect.Effect<unknown, E, R>) => what.pipe(Effect.timeout("30 seconds"), Effect.ignoreCause)

/** Deletes rows a part at a time, so that no statement holds many locks. */
const deleteRows = Effect.fnUntraced(function* (table: string, which: Statement.Fragment) {
  const sql = yield* SqlClient.SqlClient
  for (;;) {
    const gone = yield* sql`
      DELETE FROM ${sql(table)} WHERE ctid = ANY(ARRAY(SELECT ctid FROM ${sql(table)} WHERE ${which} LIMIT ${ROWS}))
      RETURNING 1 AS gone`
    if (gone.length < ROWS) return
  }
})

/** Their Bots, with their chats, turns, automations and photos; then the computers these ran on. */
const eraseBots = Effect.fnUntraced(function* ({ personId }: Gone) {
  const sql = yield* SqlClient.SqlClient
  const bots = yield* BotService
  const client = yield* Bot.client
  // In Groups their cards stay behind, and those name the owner or quote what they were asked.
  yield* sql`
    UPDATE messages SET body = '', deleted_at = COALESCE(deleted_at, ${yield* now})
    WHERE kind IN ('bot-request', 'approval') AND body <> '' AND author_id IN (SELECT id FROM bots WHERE owner_id = ${personId})`
  for (const { id } of yield* sql<{ id: BotId }>`SELECT id FROM bots WHERE owner_id = ${personId} ORDER BY id`) {
    yield* stop(client(id).Retire())
    yield* bots.remove(personId, id)
    yield* deleteRows("receipt_log", sql`member_id = ${id}`)
  }
  yield* sql`DELETE FROM connectors WHERE owner_id = ${personId}`
  // Where a Bot has no model of its own, "the owner's choice" stands for its AI company, by the owner's id.
  const { key } = aiCompanyOf(null, null, personId)
  yield* sql`DELETE FROM ai_consents WHERE company = ${key}`
  yield* sql`
    UPDATE outside_contacts SET ai_companies = array_remove(ai_companies, ${key}) WHERE ${key} = ANY (ai_companies)`
})

/** The conversations nobody is left in: with other people's Bots, with somebody whose account is gone too, and their own Groups and Channels. */
const eraseConversations = Effect.fnUntraced(function* ({ personId }: Gone) {
  const sql = yield* SqlClient.SqlClient
  const store = yield* PhotoStore
  const settle = yield* makeSettleBots
  for (const { id } of yield* sql<{ id: GroupId }>`SELECT id FROM groups WHERE owner_id = ${personId}`)
    yield* purgeGroup(id, 0)
  const withBots = yield* sql<{ id: string; botId: BotId }>`
    SELECT c.id, c.bot_id FROM conversations c JOIN bots b ON b.id = c.bot_id
    WHERE c.kind = 'bot-chat' AND c.pair_key = ${personId} || ':' || c.bot_id`
  yield* stop(settle(withBots.map((c) => c.botId)))
  const alone = yield* sql<{ id: string; channelId: string | null }>`
    SELECT ch.conversation_id AS id, ch.id AS channel_id FROM channels ch
    JOIN channel_members cm ON cm.channel_id = ch.id AND cm.member_id = ${personId} AND cm.role = 'owner'
    UNION ALL
    SELECT c.id, NULL FROM participants p JOIN conversations c ON c.id = p.conversation_id AND c.kind = 'chat'
    WHERE p.member_id = ${personId} AND NOT EXISTS (
      SELECT 1 FROM participants o JOIN people ON people.id = o.member_id WHERE o.conversation_id = c.id)`
  for (const c of [...withBots.map((c) => ({ id: c.id, channelId: null })), ...alone])
    yield* sql.withTransaction(
      Effect.andThen(
        eraseConversation(c.id),
        c.channelId === null ? Effect.void : store.remove(`channels/${c.channelId}`),
      ),
    )
})

/** Posts in the Channels that live on are the Channel's own; comments aren't. */
const givePosts = Effect.fnUntraced(function* ({ personId }: Gone) {
  const sql = yield* SqlClient.SqlClient
  for (;;) {
    const given = yield* sql`
      UPDATE messages m SET author_id = c.channel_id, client_id = NULL FROM conversations c
      WHERE c.id = m.conversation_id AND m.id = ANY(ARRAY(
        SELECT x.id FROM messages x JOIN conversations xc ON xc.id = x.conversation_id AND xc.kind = 'channel'
        WHERE x.author_id = ${personId} AND x.thread_root_id IS NULL AND x.kind <> 'system' LIMIT ${BATCH}))
      RETURNING m.id`
    if (given.length < BATCH) return
  }
})

/**
 * Walks all messages once: empties those they wrote and the notices about them, and takes their name out of what others
 * wrote (a mention, "Forwarded from", a contact card, who closed or handles a Thread).
 */
const eraseMessages = Effect.fnUntraced(function* (gone: Gone, batch: number) {
  const sql = yield* SqlClient.SqlClient
  const { personId: me, displayName } = gone
  const card = JSON.stringify({ contact: { memberId: me } })
  const mention = JSON.stringify([{ memberId: me }])
  // Copies from before `forwarded_person` say only a name. It goes when it is theirs, unless a Channel has it too.
  const channels = yield* sql`SELECT 1 FROM channels WHERE name = ${displayName} LIMIT 1`
  const forwarded = sql`(m.forwarded_from = ${me} OR m.forwarded_person = ${me} OR (${channels.length === 0}
    AND m.forwarded_name = ${displayName} AND m.forwarded_from IS NULL AND m.forwarded_person IS NULL))`
  // CASE, since only a notice's body is JSON.
  const notice = sql`(CASE WHEN m.kind = 'system' AND m.ref = ${GROUP_EVENT_REF} AND m.body <> ''
    THEN strpos(m.body, ${me}) > 0 OR EXISTS (
      SELECT 1 FROM messages pinned WHERE pinned.author_id = ${me} AND pinned.id = m.body::jsonb ->> 'message')
    ELSE false END)`
  const full = sql`(m.deleted_at IS NULL OR m.body <> '' OR m.content IS NOT NULL OR m.link_url IS NOT NULL
    OR m.thread_title IS NOT NULL OR m.mentions <> '[]'::jsonb OR m.client_id IS NOT NULL OR m.story_reaction IS NOT NULL
    OR m.forwarded_name IS NOT NULL OR m.forwarded_from IS NOT NULL OR m.forwarded_person IS NOT NULL)`

  let after = ""
  for (;;) {
    const found = yield* sql<{ id: string; conversationId: string; threadRootId: string | null; erase: boolean }>`
      SELECT m.id, m.conversation_id, m.thread_root_id, (m.author_id = ${me} OR ${notice}) AS erase FROM messages m
      WHERE m.id > ${after} AND ((m.author_id = ${me} AND ${full}) OR ${forwarded} OR ${notice}
        OR m.thread_closed_by = ${me} OR m.decider_id = ${me} OR m.thread_owner = ${me}
        OR m.mentions @> ${mention}::jsonb OR m.content @> ${card}::jsonb)
      ORDER BY m.id LIMIT ${batch}`
    if (found.length === 0) return
    after = found.at(-1)!.id
    const theirs = found.filter((m) => m.erase).map((m) => m.id)
    const others = found.filter((m) => !m.erase).map((m) => m.id)
    yield* sql.withTransaction(
      Effect.gen(function* () {
        yield* sql`
          SELECT id FROM conversations WHERE id = ANY(${[...new Set(found.map((m) => m.conversationId))]}::text[])
          ORDER BY id FOR UPDATE`
        yield* sql`
          SELECT id FROM messages
          WHERE id = ANY(${[...new Set(found.flatMap((m) => [m.id, m.threadRootId ?? m.id]))]}::text[])
          ORDER BY id FOR UPDATE`
        if (theirs.length > 0) yield* empty(theirs)
        if (others.length > 0) yield* takeNameOut(gone, others, forwarded)
      }),
    )
  }
})

/** In a transaction that holds these messages: as if each was deleted, and nothing of it left anywhere. */
const empty = Effect.fnUntraced(function* (ids: ReadonlyArray<string>) {
  const sql = yield* SqlClient.SqlClient
  const these = sql`ANY(${ids}::text[])`
  yield* dropMessageFiles(sql`m.id = ${these}`)
  yield* sql`
    UPDATE messages root SET reply_count = GREATEST(root.reply_count - x.n, 0)
    FROM (SELECT thread_root_id, count(*)::int AS n FROM messages
          WHERE id = ${these} AND deleted_at IS NULL AND kind <> 'system' AND thread_root_id IS NOT NULL
          GROUP BY thread_root_id) x
    WHERE root.id = x.thread_root_id`
  yield* dropPins(sql, ids)
  for (const table of [
    "reactions",
    "poll_votes",
    "todo_marks",
    "saved_posts",
    "inbox_items",
    "email_outbox",
    "push_events",
  ])
    yield* sql`DELETE FROM ${sql(table)} WHERE message_id = ${these}`
  yield* sql`DELETE FROM push_deliveries WHERE message_id = ${these} OR message_ids && ${ids}::text[]`
  const links = yield* sql<{ url: string }>`
    SELECT DISTINCT link_url AS url FROM messages WHERE id = ${these} AND link_url IS NOT NULL`
  yield* sql`
    UPDATE messages SET deleted_at = COALESCE(deleted_at, ${yield* now}), body = '', content = NULL, page_images = NULL,
      poll_closed_at = NULL, mentions = '[]'::jsonb, stickers = '[]'::jsonb, link_url = NULL, automation = NULL,
      client_id = NULL, forwarded_from = NULL, forwarded_name = NULL, forwarded_person = NULL, story_reaction = NULL,
      thread_title = NULL, thread_title_by = NULL, tags = '{}', media_kind = NULL, has_link = false
    WHERE id = ${these}`
  // An address may be a secret, so its preview stays only while somebody else's message has it.
  yield* sql`
    DELETE FROM link_previews p WHERE p.url = ANY(${links.map((l) => l.url)}::text[])
      AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.link_url = p.url)`
  // The trigger on `messages` took what names one of them; what was read together with them goes too. The room is read
  // again with its next messages.
  yield* sql`
    DELETE FROM reading_items WHERE reading_id IN (
      SELECT r.id FROM readings r JOIN messages m ON m.conversation_id = r.conversation_id
        AND m.seq > r.from_seq AND m.seq <= r.through_seq
      WHERE m.id = ${these} AND m.kind <> 'system')`
})

/** In a transaction that holds these messages, which others wrote. */
const takeNameOut = Effect.fnUntraced(function* (
  { personId: me, handle, displayName }: Gone,
  ids: ReadonlyArray<string>,
  forwarded: Statement.Fragment,
) {
  const sql = yield* SqlClient.SqlClient
  const these = sql`ANY(${ids}::text[])`
  yield* sql`
    UPDATE messages m SET forwarded_from = NULL, forwarded_name = NULL, forwarded_person = NULL
    WHERE m.id = ${these} AND ${forwarded}`
  yield* sql`
    UPDATE messages SET thread_closed_by = NULLIF(thread_closed_by, ${me}), decider_id = NULLIF(decider_id, ${me}),
      thread_owner = NULLIF(thread_owner, ${me})
    WHERE id = ${these} AND ${me} IN (thread_closed_by, decider_id, thread_owner)`
  yield* sql`
    UPDATE messages SET content = jsonb_set(content, '{contact}', content -> 'contact'
      || ${JSON.stringify({ name: DELETED_NAME, phone: null, email: null })}::jsonb)
    WHERE id = ${these} AND content -> 'contact' ->> 'memberId' = ${me}`
  const mentioning = yield* sql<{ id: string } & Mentioned<Mention, { start: number; end: number }>>`
    SELECT id, body, mentions, stickers FROM messages
    WHERE id = ${these} AND mentions @> ${JSON.stringify([{ memberId: me }])}::jsonb`
  for (const m of mentioning) {
    const { body, mentions, stickers } = unname(m, me)
    if (body !== m.body)
      yield* sql`
        UPDATE messages SET body = ${body}, mentions = ${JSON.stringify(mentions)}::jsonb,
          stickers = ${JSON.stringify(stickers)}::jsonb WHERE id = ${m.id}`
  }
  yield* sql`
    UPDATE inbox_items
    SET preview = left(replace(regexp_replace(preview, ${`@${handle}\\y`}, ${`@${DELETED_HANDLE}`}, 'g'), ${displayName}, ${DELETED_NAME}), 140)
    WHERE message_id = ${these}`
})

/** The Stories of others that name them. */
const eraseFromStories = Effect.fnUntraced(function* ({ personId: me }: Gone) {
  const sql = yield* SqlClient.SqlClient
  const mentioning = yield* sql<{ id: string } & Mentioned<Mention, { start: number; end: number }>>`
    SELECT id, caption AS body, mentions, '[]'::jsonb AS stickers FROM stories
    WHERE mentions @> ${JSON.stringify([{ memberId: me }])}::jsonb`
  for (const s of mentioning) {
    const { body, mentions } = unname(s, me)
    if (body !== s.body)
      yield* sql`UPDATE stories SET caption = ${body}, mentions = ${JSON.stringify(mentions)}::jsonb WHERE id = ${s.id}`
  }
  // A Story for them alone keeps the id: an empty list isn't an audience, and any other would show it to more people.
  yield* sql`
    UPDATE stories SET audience = jsonb_set(audience, '{personIds}', (audience -> 'personIds') - ${me}::text)
    WHERE audience -> 'personIds' @> to_jsonb(${me}::text) AND jsonb_array_length(audience -> 'personIds') > 1`
  yield* sql`
    UPDATE stories SET audience = jsonb_set(audience, '{except}', (audience -> 'except') - ${me}::text)
    WHERE audience -> 'except' @> to_jsonb(${me}::text)`
})

/** Everything small that names them and that no foreign key takes along (the table in specs/account-deletion/SPEC.md §4). */
const eraseTraces = Effect.fnUntraced(function* ({ personId: me, displayName }: Gone) {
  const sql = yield* SqlClient.SqlClient
  for (const table of [
    "reactions",
    "poll_votes",
    "todo_marks",
    "thread_reads",
    "thread_subscriptions",
    "receipt_log",
    "group_bans",
    "group_member_roles",
  ])
    yield* deleteRows(table, sql`member_id = ${me}`)
  yield* deleteRows("message_pins", sql`(pinned_by = ${me} OR member_id = ${me})`)
  yield* deleteRows("inbox_items", sql`actor_id = ${me}`)
  yield* sql`DELETE FROM group_overwrites WHERE target_kind = 'member' AND target_id = ${me}`
  yield* sql`DELETE FROM bot_grants WHERE subject_kind = 'person' AND subject_id = ${me}`
  yield* sql`DELETE FROM story_hidden WHERE owner_key = ${me}`
  yield* sql`DELETE FROM parked_rows WHERE data ->> 'member_id' = ${me}`
  yield* sql`DELETE FROM summary_changes WHERE person_id = ${me}`
  yield* sql`DELETE FROM reading_items WHERE people @> to_jsonb(${me}::text)`
  yield* sql`
    UPDATE privacy_rules SET allow = allow - ${me}::text, deny = deny - ${me}::text
    WHERE allow @> to_jsonb(${me}::text) OR deny @> to_jsonb(${me}::text)`
  yield* sql`UPDATE approvals SET decided_by = NULL, answers = NULL WHERE decided_by = ${me}`
  yield* sql`UPDATE bot_turns SET asker_id = NULL WHERE asker_id = ${me}`
  yield* sql`
    UPDATE team_runs SET state = 'stopped', ended_at = ${yield* now}, pending = NULL
    WHERE starter_id = ${me} AND state IN ('running', 'limit')`
  yield* sql`UPDATE connections SET created_by = '' WHERE created_by = ${me}`
  yield* sql`UPDATE channel_links SET linked_by = '' WHERE linked_by = ${me}`
  yield* sql`UPDATE group_bans SET reason = NULL WHERE by = ${me} AND reason IS NOT NULL`
  // What woke other people's Bots: a message of theirs, or that they joined. One that hasn't run yet doesn't any more.
  yield* sql`
    UPDATE automation_runs r SET payload = NULL, summary = NULL,
      reason = CASE WHEN r.reason = ${`${displayName} joined`} THEN 'Someone joined' ELSE r.reason END,
      outcome = CASE WHEN r.outcome = 'queued' AND r.turn_id IS NULL THEN 'skipped' ELSE r.outcome END
    WHERE r.reason = ${`${displayName} joined`} OR ((r.payload IS NOT NULL OR r.summary IS NOT NULL) AND EXISTS (
      SELECT 1 FROM messages m WHERE m.author_id = ${me} AND m.id IN (r.place_thread_root_id, r.event_key)))`
  yield* sql`
    UPDATE conversations c SET pair_key = NULL FROM participants p
    WHERE p.conversation_id = c.id AND p.member_id = ${me} AND c.pair_key IS NOT NULL`
})

/** Erases what is left of one account; done when it returns. */
export const eraseAccount = Effect.fn("eraseAccount")(function* (gone: Gone, batch: number = BATCH) {
  const sql = yield* SqlClient.SqlClient
  yield* eraseBots(gone)
  yield* eraseConversations(gone)
  yield* givePosts(gone)
  yield* eraseMessages(gone, batch)
  yield* eraseFromStories(gone)
  yield* eraseTraces(gone)
  yield* eraseFilesOf(gone.personId)
  yield* (yield* PhotoStore).remove(accountPhotoKey(gone.personId))
  // Last: until here the next round starts over. With it goes the name.
  yield* sql`DELETE FROM account_deletions WHERE person_id = ${gone.personId}`
  yield* emptyTrash()
})
