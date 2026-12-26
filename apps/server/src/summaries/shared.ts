import {
  CAPABILITY_ALL_STEPS,
  CAPABILITY_BOT_RECIPES,
  CAPABILITY_DELETE_THREAD,
  SUMMARY_HANDLE_PREFIX,
  type BotId,
  type ConnectorId,
  type ConversationId,
  type GroupId,
  type PersonId,
  type RoomId,
} from "@nawah/contracts"
import type { SqlClient } from "effect/sql"
import { sha256 } from "../util.ts"
import { notHidden } from "../messages/hides.ts"

type Sql = SqlClient.SqlClient

/** Unsettled items older than this are forgotten: nobody closed them, and nobody will. */
export const OPEN_ITEM_MS = 14 * 86_400_000

/**
 * The Bot that reads the room of conversation `c`: its owner turned summaries on, no admin turned them off, and both
 * the Bot and its owner are in the room (what a Bot reads, its owner can see on their computer). Not in a forum room,
 * which shows its Posts and no messages to put a summary between. Every query that makes
 * or shows anything joins this, so what no longer holds shows nothing. Aliases: r room, g Group, bp place, b Bot, ba and
 * bo the Bot's and its owner's account.
 */
export const readerJoins = (sql: Sql) => sql`
  JOIN rooms r ON r.conversation_id = c.id AND r.kind <> 'forum'
  JOIN groups g ON g.id = r.group_id AND NOT g.summaries_off
  JOIN bot_places bp ON bp.group_id = g.id AND bp.summaries
  JOIN bots b ON b.id = bp.bot_id AND b.kind <> 'me'
  JOIN accounts ba ON ba.id = b.id
  JOIN accounts bo ON bo.id = b.owner_id
  JOIN participants pb ON pb.conversation_id = c.id AND pb.member_id = b.id
  JOIN participants po ON po.conversation_id = c.id AND po.member_id = b.owner_id`

/** The messages `m` a reading is made of: what people and Bots said, finished and still there. */
export const said = (sql: Sql) => sql`m.kind IN ('text', 'bot-reply') AND m.deleted_at IS NULL AND NOT m.streaming`

/**
 * Message `m` is unread for `me`, whose mark in the conversation is `readSeq`: past the mark, not their own, not hidden, and not in
 * a thread they read further than that.
 */
export const unreadFor = (sql: Sql, me: PersonId, readSeq: number) => sql`
  m.seq > ${readSeq} AND m.author_id <> ${me} AND ${notHidden(sql, me)}
  AND (m.thread_root_id IS NULL OR m.also_sent_to_room OR m.seq > COALESCE((
    SELECT tr.read_seq FROM thread_reads tr WHERE tr.root_id = m.thread_root_id AND tr.member_id = ${me}), 0))`

/**
 * What a computer's connector must be able to do for a summary turn to run there: make a folder that isn't a project,
 * tell of everything the agent does, and delete the thread afterwards. One that keeps a tool to itself would let a turn use it unseen.
 */
export const SUMMARY_CAPABILITIES = JSON.stringify([
  CAPABILITY_BOT_RECIPES,
  CAPABILITY_ALL_STEPS,
  CAPABILITY_DELETE_THREAD,
])

export interface Reader {
  readonly botId: BotId
  readonly botName: string
  readonly handle: string
  readonly ownerId: PersonId
  readonly ownerName: string
  readonly groupId: GroupId
  readonly groupName: string
  readonly roomId: RoomId
  readonly roomName: string
  readonly connectorId: ConnectorId
  readonly paused: boolean
  readonly followUps: boolean
  /** What the owner tells the Bot about this Group. */
  readonly instructions: string
}

export const READER_COLUMNS = `b.id AS bot_id, ba.display_name AS bot_name, ba.handle, b.owner_id,
  bo.display_name AS owner_name, g.id AS group_id, g.name AS group_name, r.id AS room_id, r.name AS room_name,
  b.connector_id, b.paused, bp.summaries_follow_ups AS follow_ups, bp.instructions`

/**
 * The folder of a Bot's readings of one room, or of one person's follow-ups there (`personId`). Apart from the Bot's own,
 * which holds files from its other chats, and from each other: an agent's program may keep a memory per folder, and what
 * one room planted in it must not reach another. The connector takes a folder's name as a Bot handle, so this is one that
 * no account can take (`isReservedHandle`).
 */
export const summaryFolder = (botId: BotId, conversationId: ConversationId, personId: PersonId | null): string =>
  `${SUMMARY_HANDLE_PREFIX}${sha256([botId, conversationId, personId ?? ""].join(" ")).slice(0, 20)}`

/** What the Bot entity starts such a turn with. */
export interface SummaryStart {
  readonly t3ThreadId: string | null
  readonly title: string
  readonly text: string
}
