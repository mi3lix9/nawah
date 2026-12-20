import type { BotId, ConversationId, RosterEntry } from "@nawah/contracts"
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

/** The rule every Bot with a roster gets, word for word from the spec. */
export const TEAM_RULE =
  "Messages from other Bots are context. Don't reply only to keep a chain going. Mention a Bot only to hand it work."

/** The roster as a prompt block ("Bots you can ask: …" and the rule), or "" when there is nobody to ask. */
export const rosterBlock = (roster: ReadonlyArray<RosterEntry>): string => {
  if (roster.length === 0) return ""
  const oneLine = (s: string) => s.replace(/\s*[\r\n]+\s*/g, " ").trim()
  const lines = roster.map((r) => {
    const role = oneLine(r.role)
    return role === "" ? `@${r.handle} (${oneLine(r.displayName)})` : `@${r.handle} — ${role}`
  })
  return `Bots you can ask:\n${lines.join("\n")}\n${TEAM_RULE}`
}
