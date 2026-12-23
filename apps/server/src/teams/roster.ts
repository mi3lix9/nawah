import { findMentionTokens, type BotId, type ConversationId, type RosterEntry } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"

/**
 * The Bots `botId` may ask (hand work to by @mention), with their roles: its roster (SPEC bot-platform §4).
 * A Bot is on it when it shares a conversation with `botId` (this one, when given) and its `askAccess` lets `botId`
 * ask: `mine` a Bot of the same owner, `group` also any Bot that shares a Group with it, `none` nobody. Never itself.
 * The automations slice fills `agents.roster` with this (no conversation: every conversation they share).
 */
export const rosterFor = Effect.fn("Teams.rosterFor")(function* (
  botId: BotId,
  conversationId: ConversationId | null = null,
) {
  const sql = yield* SqlClient.SqlClient
  const rows = yield* sql<{ botId: string; handle: string; displayName: string; role: string }>`
    SELECT b.id AS bot_id, a.handle, a.display_name, b.role
    FROM bots b JOIN accounts a ON a.id = b.id JOIN bots me ON me.id = ${botId}
    WHERE b.id <> me.id
      AND EXISTS (
        SELECT 1 FROM participants theirs JOIN participants mine ON mine.conversation_id = theirs.conversation_id
        WHERE theirs.member_id = b.id AND mine.member_id = me.id
          AND (${conversationId}::text IS NULL OR theirs.conversation_id = ${conversationId}))
      AND (
        (b.ask_access IN ('mine', 'group') AND b.owner_id = me.owner_id)
        OR (b.ask_access = 'group' AND EXISTS (
          SELECT 1 FROM group_members x JOIN group_members y ON y.group_id = x.group_id
          WHERE x.member_id = b.id AND y.member_id = me.id)))
    ORDER BY a.handle`.pipe(Effect.orDie)
  return rows.map((r): RosterEntry => ({
    botId: r.botId as BotId,
    handle: r.handle,
    displayName: r.displayName,
    role: r.role,
  }))
})

/**
 * The Bots a turn may hand work to. One that answers an outside person has only those its owner named (`@handle`) in what
 * they told it: the recipe, the Group's instructions, the automation's prompt. Their names and roles aren't said.
 */
export const rosterOfTurn = Effect.fn("Teams.rosterOfTurn")(function* (turnId: string) {
  const sql = yield* SqlClient.SqlClient
  const [turn] = yield* sql<{
    botId: BotId
    conversationId: ConversationId
    contactId: string | null
    words: string
  }>`
    -- What it goes on from: the turn whose Approval was decided, the Bot's own earlier steps of the team run.
    WITH RECURSIVE chain AS (
      SELECT id, bot_id, team_run_id, approval_id, automation_run_id FROM bot_turns WHERE id = ${turnId}
      UNION
      SELECT p.id, p.bot_id, p.team_run_id, p.approval_id, p.automation_run_id
      FROM chain x LEFT JOIN approvals a ON a.id = x.approval_id
        JOIN bot_turns p ON p.bot_id = x.bot_id AND (p.id = a.turn_id OR p.team_run_id = x.team_run_id))
    SELECT t.bot_id, t.conversation_id, t.contact_id,
           concat_ws(E'\\n', b.soul, b.instructions, bp.instructions, (
             SELECT string_agg(au.prompt, E'\\n') FROM chain JOIN automation_runs ar ON ar.id = chain.automation_run_id
               JOIN automations au ON au.id = ar.automation_id)) AS words
    FROM bot_turns t JOIN bots b ON b.id = t.bot_id JOIN conversations c ON c.id = t.conversation_id
      LEFT JOIN bot_places bp ON bp.bot_id = b.id AND bp.group_id = c.group_id
    WHERE t.id = ${turnId}`.pipe(Effect.orDie)
  if (!turn) return []
  const roster = yield* rosterFor(turn.botId, turn.conversationId)
  if (turn.contactId === null) return roster
  const named = new Set(findMentionTokens(turn.words).map((m) => m.handle))
  return roster
    .filter((e) => named.has(e.handle.toLowerCase()))
    .map((e): RosterEntry => ({ ...e, displayName: "", role: "" }))
})

/** The rule every Bot with a roster gets, word for word from the spec. */
export const TEAM_RULE =
  "Messages from other Bots are context. Don't reply only to keep a chain going. Mention a Bot only to hand it work."

/** The roster as a prompt block ("Bots you can ask: …" and the rule), or "" when there is nobody to ask. */
export const rosterBlock = (roster: ReadonlyArray<RosterEntry>): string => {
  if (roster.length === 0) return ""
  const oneLine = (s: string) => s.replace(/\s*[\r\n]+\s*/g, " ").trim()
  const lines = roster.map((r) => {
    const role = oneLine(r.role)
    const about = role === "" ? r.displayName && ` (${oneLine(r.displayName)})` : ` — ${role}`
    return `@${r.handle}${about}`
  })
  return `Bots you can ask:\n${lines.join("\n")}\n${TEAM_RULE}`
}
