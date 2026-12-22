import {
  Forbidden,
  Invalid,
  NotFound,
  type BotGrant,
  type BotId,
  type GrantLevel,
  type GrantSubjectKind,
  type PersonId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { BotService } from "./BotService.ts"

interface GrantRow {
  readonly botId: string
  readonly subjectKind: GrantSubjectKind
  readonly subjectId: string
  readonly subjectName: string | null
  readonly level: GrantLevel
  readonly by: string
  readonly createdAt: number
}

const toGrant = (r: GrantRow): BotGrant => ({
  botId: r.botId as BotId,
  subjectKind: r.subjectKind,
  subjectId: r.subjectId,
  subjectName: r.subjectName ?? "",
  level: r.level,
  by: r.by as PersonId,
  createdAt: r.createdAt,
})

/** People and Groups with a level on a Bot (SPEC permissions §C "Levels"). Owner only. */
export class BotGrants extends Context.Service<
  BotGrants,
  {
    /** At most 100, oldest first; `after*` is the last row of the previous page. */
    list(
      me: PersonId,
      botId: BotId,
      afterCreatedAt: number | null,
      afterSubjectId: string | null,
    ): Effect.Effect<Array<BotGrant>, NotFound | Forbidden>
    /** Gives or changes a level. NotFound for an unknown person or Group; Invalid for the owner. */
    set(
      me: PersonId,
      botId: BotId,
      subjectKind: GrantSubjectKind,
      subjectId: string,
      level: GrantLevel,
    ): Effect.Effect<BotGrant, NotFound | Forbidden | Invalid>
    remove(
      me: PersonId,
      botId: BotId,
      subjectKind: GrantSubjectKind,
      subjectId: string,
    ): Effect.Effect<void, NotFound | Forbidden>
  }
>()("@nawah/server/bots/BotGrants") {
  static readonly layer = Layer.effect(
    BotGrants,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const bots = yield* BotService

      const SELECT = sql`
        SELECT g.bot_id, g.subject_kind, g.subject_id, g.level, g."by", g.created_at,
               CASE g.subject_kind WHEN 'person' THEN a.display_name ELSE gr.name END AS subject_name
        FROM bot_grants g LEFT JOIN accounts a ON g.subject_kind = 'person' AND a.id = g.subject_id
                          LEFT JOIN groups gr ON g.subject_kind = 'group' AND gr.id = g.subject_id`

      const list = Effect.fn("BotGrants.list")(function* (
        me: PersonId,
        botId: BotId,
        afterCreatedAt: number | null,
        afterSubjectId: string | null,
      ) {
        yield* bots.requireOwner(me, botId)
        const rows = yield* sql<GrantRow>`
          ${SELECT} WHERE g.bot_id = ${botId}
            AND (${afterCreatedAt}::float8 IS NULL OR (g.created_at, g.subject_id) > (${afterCreatedAt}::float8, ${afterSubjectId ?? ""}))
          ORDER BY g.created_at, g.subject_id LIMIT 100`.pipe(Effect.orDie)
        return rows.map(toGrant)
      })

      const set = Effect.fn("BotGrants.set")(function* (
        me: PersonId,
        botId: BotId,
        subjectKind: GrantSubjectKind,
        subjectId: string,
        level: GrantLevel,
      ) {
        const bot = yield* bots.requireOwner(me, botId)
        if (subjectKind === "person") {
          if (subjectId === bot.ownerId) return yield* new Invalid({ message: "The owner always has full access" })
          const [p] = yield* sql`SELECT 1 FROM people WHERE id = ${subjectId}`.pipe(Effect.orDie)
          if (!p) return yield* new NotFound({ what: "person", id: subjectId })
        } else {
          const [g] = yield* sql`
            SELECT 1 FROM groups WHERE id = ${subjectId} AND ${workspace.groupShown(sql`id`)}`.pipe(Effect.orDie)
          if (!g) return yield* new NotFound({ what: "group", id: subjectId })
        }
        const t = yield* now
        yield* sql`
          INSERT INTO bot_grants (bot_id, subject_kind, subject_id, level, "by", created_at)
          VALUES (${botId}, ${subjectKind}, ${subjectId}, ${level}, ${me}, ${t})
          ON CONFLICT (bot_id, subject_kind, subject_id) DO UPDATE SET level = EXCLUDED.level, "by" = EXCLUDED."by"`.pipe(
          Effect.orDie,
        )
        const [row] = yield* sql<GrantRow>`
          ${SELECT} WHERE g.bot_id = ${botId} AND g.subject_kind = ${subjectKind} AND g.subject_id = ${subjectId}`.pipe(
          Effect.orDie,
        )
        return toGrant(row!)
      })

      const remove = Effect.fn("BotGrants.remove")(function* (
        me: PersonId,
        botId: BotId,
        subjectKind: GrantSubjectKind,
        subjectId: string,
      ) {
        yield* bots.requireOwner(me, botId)
        yield* sql`
          DELETE FROM bot_grants WHERE bot_id = ${botId} AND subject_kind = ${subjectKind} AND subject_id = ${subjectId}`.pipe(
          Effect.orDie,
        )
      })

      return BotGrants.of({ list, set, remove })
    }),
  )
}
