import type { ConversationId, GroupId, NowLine, PersonId } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { Workspace } from "../workspace/Workspace.ts"
import { now } from "../util.ts"
import { OPEN_ITEM_MS, readerJoins } from "./shared.ts"
import { SummaryEvents } from "./SummaryEvents.ts"
import { SummarySettings } from "./SummarySettings.ts"

/** The line in the chat list that says where a room stands, from its last reading (specs/bot-summaries/SPEC.md §2). */
export class NowLines extends Context.Service<
  NowLines,
  {
    /** Every line I may see: of rooms I am in, where I want them, while no newer message came. */
    list(me: PersonId): Effect.Effect<Array<NowLine>>
    /** Tells everyone in the conversation what its line is for them now. */
    announce(conversationId: ConversationId): Effect.Effect<void>
  }
>()("@nawah/server/summaries/NowLines") {
  static readonly layer = Layer.effect(
    NowLines,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const settings = yield* SummarySettings
      const workspace = yield* Workspace
      const events = yield* SummaryEvents

      /** One person's lines, or one conversation's for each of its people. */
      const lines = Effect.fnUntraced(function* (of: { me: PersonId } | { conversationId: ConversationId }) {
        if (!settings.on) return []
        const rows = yield* sql<NowLine & { personId: PersonId; groupId: GroupId }>`
          SELECT p.member_id AS person_id, g.id AS group_id, c.id AS conversation_id, last.now_line AS text,
                 last.main_seq AS through_seq, needs.n > 0 AS needs_me, needs.due
          FROM participants p JOIN conversations c ON c.id = p.conversation_id ${readerJoins(sql)}
            JOIN LATERAL (
              SELECT x.now_line, x.main_seq FROM readings x
              WHERE x.conversation_id = c.id AND x.bot_id = b.id AND x.state = 'published'
              ORDER BY x.through_seq DESC, x.created_at DESC LIMIT 1) last ON true
            JOIN LATERAL (
              SELECT count(*) AS n, min(i.due) AS due FROM reading_items i
              WHERE i.conversation_id = c.id AND i.kind = 'needs' AND i.settled_at IS NULL
                AND i.created_at > ${(yield* now) - OPEN_ITEM_MS} AND i.people @> to_jsonb(p.member_id)) needs ON true
            LEFT JOIN summary_choices sc ON sc.person_id = p.member_id AND sc.group_id = g.id
          WHERE ${"me" in of ? sql`p.member_id = ${of.me}` : sql`c.id = ${of.conversationId}`}
            AND last.now_line IS NOT NULL AND last.main_seq = c.last_main_seq AND COALESCE(sc.now_line, true)
          ORDER BY c.id LIMIT 2000`
        return yield* Effect.filter(rows, (r) => workspace.shows(r.groupId))
      }, Effect.orDie)

      const toLine = ({ conversationId, text, throughSeq, needsMe, due }: NowLine): NowLine => ({
        conversationId,
        text,
        throughSeq,
        needsMe,
        due,
      })

      const list = Effect.fn("NowLines.list")(function* (me: PersonId) {
        return (yield* lines({ me })).map(toLine)
      })

      const announce = Effect.fn("NowLines.announce")(function* (conversationId: ConversationId) {
        const mine = new Map((yield* lines({ conversationId })).map((l) => [l.personId, toLine(l)]))
        const people = yield* sql<{ memberId: PersonId }>`
          SELECT member_id FROM participants WHERE conversation_id = ${conversationId} AND member_id LIKE 'p\\_%'`
        for (const { memberId } of people)
          yield* events.publish(memberId, {
            _tag: "NowLineChanged",
            conversationId,
            line: mine.get(memberId) ?? null,
          })
      }, Effect.orDie)

      return NowLines.of({ list, announce })
    }),
  )
}
