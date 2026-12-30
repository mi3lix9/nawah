import {
  aiCompanyOf,
  Conflict,
  known,
  needsProviderName,
  NotFound,
  type AiCompany,
  type BotId,
  type Consent,
  type ConnectorId,
  type ConsentTarget,
  type GroupId,
  type ModelSelection,
  type PersonId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { ConnectorRegistry } from "../connectors/ConnectorRegistry.ts"
import { BotService } from "../bots/BotService.ts"
import { now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { endT3Threads } from "./mayRead.ts"

/** What people answered when they were asked about a Bot and its AI company (specs/bot-consent/SPEC.md §1). */
export class BotConsent extends Context.Service<
  BotConsent,
  {
    /** My answers, newest first, for Bots and Groups that are still there. */
    list(me: PersonId): Effect.Effect<Array<Consent>>
    /** Conflict when none of the companies is the target's any more; NotFound for a Bot or Group I can't see. */
    set(
      me: PersonId,
      target: ConsentTarget,
      companies: ReadonlyArray<string>,
      allow: boolean,
    ): Effect.Effect<Array<Consent>, NotFound | Conflict>
    /** The computer came on: asks it what it calls the providers only it knows, and corrects its Bots' companies. */
    nameProviders(connectorId: ConnectorId): Effect.Effect<void>
  }
>()("@nawah/server/consent/BotConsent") {
  static readonly layer = Layer.effect(
    BotConsent,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const registry = yield* ConnectorRegistry
      const bots = yield* BotService
      const workspace = yield* Workspace

      const list = Effect.fn("BotConsent.list")(function* (me: PersonId) {
        const rows = yield* sql<{
          botId: string | null
          groupId: string | null
          company: string
          companyName: string | null
          allowed: boolean
          decidedAt: number
          name: string
          ownerName: string | null
        }>`
          SELECT a.bot_id, a.group_id, a.company, a.company_name, a.allowed, a.decided_at,
                 COALESCE(ba.display_name, g.name) AS name, COALESCE(o.display_name, chosen.display_name) AS owner_name
          FROM ai_consents a
            LEFT JOIN bots b ON b.id = a.bot_id LEFT JOIN accounts ba ON ba.id = b.id
            LEFT JOIN accounts o ON o.id = b.owner_id
            LEFT JOIN groups g ON g.id = a.group_id
            LEFT JOIN accounts chosen ON a.company = 'owner:' || chosen.id
          WHERE a.person_id = ${me} AND (a.group_id IS NULL OR (${workspace.groupShown(sql`a.group_id`)}
            AND EXISTS (SELECT 1 FROM group_members gm WHERE gm.group_id = a.group_id AND gm.member_id = ${me})))
          ORDER BY a.decided_at DESC, a.company LIMIT 500`
        return rows.map((r): Consent => ({
          target:
            r.botId !== null
              ? { _tag: "bot", botId: r.botId as BotId }
              : { _tag: "group", groupId: r.groupId as GroupId },
          name: r.name,
          company: { key: r.company, name: r.companyName },
          ownerName: r.ownerName ?? "",
          allowed: r.allowed,
          decidedAt: r.decidedAt,
        }))
      }, Effect.orDie)

      /** The companies this target's text goes to now; null when I can't see it. My own Bots don't count. */
      const companiesOf = Effect.fnUntraced(function* (me: PersonId, target: ConsentTarget) {
        if (target._tag === "bot") {
          // A Bot for everyone may be a guest anywhere; the others are seen only where they are.
          const [bot] = yield* sql<{ key: string; name: string | null }>`
            SELECT b.ai_company AS key, b.ai_company_name AS name FROM bots b
            WHERE b.id = ${target.botId} AND b.owner_id <> ${me} AND ${workspace.isMember(sql`b.owner_id`)}
              AND (b.kind = 'everywhere' OR EXISTS (
                SELECT 1 FROM participants mine JOIN participants its ON its.conversation_id = mine.conversation_id
                WHERE mine.member_id = ${me} AND its.member_id = b.id))`
          return bot ? [bot] : null
        }
        const [member] = yield* sql`
          SELECT 1 FROM group_members WHERE group_id = ${target.groupId} AND member_id = ${me}
            AND ${workspace.groupShown(sql`group_id`)}`
        if (!member) return null
        return yield* sql<AiCompany>`
          SELECT DISTINCT b.ai_company AS key, b.ai_company_name AS name
          FROM group_members gm JOIN bots b ON b.id = gm.member_id
          WHERE gm.group_id = ${target.groupId} AND b.owner_id <> ${me}`
      })

      const set = Effect.fn("BotConsent.set")(
        function* (me: PersonId, target: ConsentTarget, companies: ReadonlyArray<string>, allow: boolean) {
          const mine = target._tag === "bot" ? sql`bot_id = ${target.botId}` : sql`group_id = ${target.groupId}`
          yield* sql.withTransaction(
            Effect.gen(function* () {
              const there = yield* companiesOf(me, target)
              if (there === null)
                return yield* new NotFound({
                  what: target._tag,
                  id: target._tag === "bot" ? target.botId : target.groupId,
                })
              const t = yield* now
              // An answer for a company that is gone from here can still be taken back.
              const before = yield* sql<{ company: string; allowed: boolean }>`
                UPDATE ai_consents SET allowed = ${allow}, decided_at = ${t}
                WHERE person_id = ${me} AND ${mine} AND ${sql.in("company", companies)}
                  AND (NOT ${allow} OR ${
                    there.length === 0
                      ? sql`FALSE`
                      : sql.in(
                          "company",
                          there.map((c) => c.key),
                        )
                  })
                RETURNING company, allowed`
              const answered = new Set(before.map((r) => r.company))
              const fresh = there.filter((c) => companies.includes(c.key) && !answered.has(c.key))
              if (fresh.length === 0 && before.length === 0) return yield* new Conflict(known("bot-consent-changed"))
              for (const c of fresh)
                yield* sql`
                  INSERT INTO ai_consents (person_id, bot_id, group_id, company, company_name, allowed, decided_at)
                  VALUES (${me}, ${target._tag === "bot" ? target.botId : null},
                          ${target._tag === "group" ? target.groupId : null}, ${c.key}, ${c.name}, ${allow}, ${t})
                  ON CONFLICT DO NOTHING`
              // Only after a yes is there anything of mine in a T3 thread.
              if (!allow && before.length > 0)
                yield* target._tag === "bot"
                  ? // Its Groups have an answer of their own.
                    endT3Threads(
                      sql,
                      sql`SELECT id FROM bots WHERE id = ${target.botId}`,
                      sql`NOT EXISTS (SELECT 1 FROM group_members gm WHERE gm.group_id = c.group_id AND gm.member_id = t.bot_id)`,
                    )
                  : endT3Threads(
                      sql,
                      sql`SELECT id FROM bots WHERE ${sql.in("ai_company", companies)}`,
                      sql`c.group_id = ${target.groupId}`,
                    )
            }),
          )
          return yield* list(me)
        },
        Effect.catchTag("SqlError", Effect.die),
      )

      const nameProviders = Effect.fn("BotConsent.nameProviders")(
        function* (connectorId: ConnectorId) {
          const rows = yield* sql<{ id: BotId; ownerId: PersonId; model: ModelSelection | null; aiCompany: string }>`
            SELECT id, owner_id, model, ai_company FROM bots WHERE connector_id = ${connectorId}`
          const unsure = rows.filter((b) => needsProviderName(b.model))
          if (unsure.length === 0) return
          const { ok, models } = yield* registry.send(
            connectorId,
            (commandId) => ({ _tag: "ListModels", commandId }),
            "15 seconds",
          )
          if (!ok) return
          for (const b of unsure) {
            const provider = models?.find((m) => m.selection.instanceId === b.model!.instanceId)?.provider
            if (provider === undefined) continue
            const company = aiCompanyOf(b.model, provider, b.ownerId)
            if (company.key === b.aiCompany) continue
            yield* bots.setCompany(b.id, company)
            yield* bots.announce(b.id)
          }
        },
        // Off or slow: its next hello asks again.
        Effect.catchTags({ ConnectorOffline: () => Effect.void, CommandTimeout: () => Effect.void }),
        Effect.catchCause((cause) => Effect.logError("asking a computer for its providers failed", cause)),
      )

      return BotConsent.of({ list, set, nameProviders })
    }),
  )
}
