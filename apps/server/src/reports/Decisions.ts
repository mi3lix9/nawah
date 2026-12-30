import {
  Conflict,
  type BotId,
  type ChannelId,
  type DecisionAction,
  type DecisionId,
  Forbidden,
  type GroupId,
  known,
  type MessageId,
  NotFound,
  type PersonId,
  type PersonRecord,
  type ReportCaseId,
  type ReportDetail,
  type ReportKind,
  type StoryId,
  type SuspendDays,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { AuthService } from "../auth/AuthService.ts"
import { Bot } from "../bots/Bot.ts"
import { BotService } from "../bots/BotService.ts"
import { makeSettleBots } from "../bots/settle.ts"
import { ChannelService } from "../channels/ChannelService.ts"
import { dieCluster } from "../cluster.ts"
import { ConnectorService } from "../connectors/ConnectorService.ts"
import { GroupDeletion } from "../groups/GroupDeletion.ts"
import { MessageService } from "../messages/MessageService.ts"
import { makeGroupMoved } from "../rpc/groupMoved.ts"
import { StickerService } from "../stickers/StickerService.ts"
import { StoryService } from "../stories/StoryService.ts"
import { asPerson, newId, now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { BanSecret, banEmail, unbanEmail } from "./bans.ts"
import { ItemVisibility } from "./ItemVisibility.ts"
import { ReportService } from "./ReportService.ts"
import { ReportTeller } from "./ReportTeller.ts"
import { CASE_COLUMNS, type CaseRow, DECISION_COLUMNS, type DecisionRow, standingOf } from "./rows.ts"
import { stashItem, unstashMessage, unstashStory } from "./stash.ts"
import { BY_REPORTS } from "./withheld.ts"

const DAY = 86_400_000
/** Of what someone banned made public, the newest go from open apps at once; the rest with the next look. */
const TOLD_AT_ONCE = 200

export interface Decide {
  readonly action: DecisionAction
  readonly reason: string
  readonly days: SuspendDays | null
  readonly deleteItem: boolean
  readonly madeUp: boolean
}
type Refusal = NotFound | Forbidden | Conflict

const FITS: Partial<Record<DecisionAction, ReadonlySet<ReportKind>>> = {
  delete: new Set(["message", "story", "sticker"]),
  close: new Set(["group", "channel"]),
  "remove-bot": new Set(["bot", "message"]),
}

/**
 * What the owner, trusted people and moderators do about a report, and undoing it when an appeal is accepted
 * (specs/safety/REPORTS.md §4, §5). A decision is written down first, then carried out: every step can run again.
 */
export class Decisions extends Context.Service<
  Decisions,
  {
    decide(me: PersonId, id: ReportCaseId, what: Decide): Effect.Effect<ReportDetail, Refusal>
    decideInGroup(
      me: PersonId,
      id: ReportCaseId,
      action: "delete" | "dismiss",
      reason: string,
    ): Effect.Effect<void, Refusal>
    sanction(
      me: PersonId,
      personId: PersonId,
      action: "suspend" | "ban" | "lift",
      days: SuspendDays | null,
      reason: string,
    ): Effect.Effect<PersonRecord, Refusal>
    answerAppeal(me: PersonId, id: DecisionId, accept: boolean, reply: string): Effect.Effect<ReportDetail, Refusal>
  }
>()("@nawah/server/reports/Decisions") {
  static readonly layer = Layer.effect(
    Decisions,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const secret = yield* BanSecret
      const reports = yield* ReportService
      const teller = yield* ReportTeller
      const visibility = yield* ItemVisibility
      const workspace = yield* Workspace
      const messages = yield* MessageService
      const stories = yield* StoryService
      const stickers = yield* StickerService
      const channels = yield* ChannelService
      const groups = yield* GroupDeletion
      const auth = yield* AuthService
      const connectors = yield* ConnectorService
      const bots = yield* BotService
      const botClient = yield* Bot.client
      const settle = yield* makeSettleBots
      const groupMoved = yield* makeGroupMoved
      const withSql = Effect.provideService(SqlClient.SqlClient, sql)
      const withBans = <A, E>(self: Effect.Effect<A, E, SqlClient.SqlClient>) =>
        self.pipe(withSql, Effect.provideService(BanSecret, secret))

      // ── carrying out ──────────────────────────────────────────────────────────────────────────

      const itemOf = (c: CaseRow) => ({ kind: c.kind, id: c.targetId, authorId: c.authorId })

      const removeItem = Effect.fnUntraced(function* (c: CaseRow, decisionId: string) {
        const t = c.targetId
        if (c.kind === "message") yield* messages.removeReported(t as MessageId)
        if (c.kind === "story") yield* stories.removeReported(t as StoryId)
        if (c.kind === "sticker") {
          // A deleted sticker still shows where it was sent: this one doesn't.
          yield* visibility.withhold({ ...itemOf(c), authorId: null }, decisionId)
          yield* stickers.setRemoved(t, true)
        }
        yield* sql`DELETE FROM withheld WHERE item_id = ${t} AND by = ${BY_REPORTS}`.pipe(Effect.orDie)
      })

      const botsOf = (personId: string) =>
        sql<{ id: BotId }>`SELECT id FROM bots WHERE owner_id = ${personId}`.pipe(
          Effect.map((r) => r.map((b) => b.id)),
          Effect.orDie,
        )

      /** Their Bots stop where they are, or may go on. One that can't be told finds out with its next turn. */
      const tellBots = (personId: string) =>
        Effect.flatMap(botsOf(personId), settle).pipe(
          Effect.catchCause((cause) => Effect.logError("telling someone's Bots about a decision failed", cause)),
        )

      /** Posts, comments and Stories of theirs that are up. */
      const publicOf = (personId: string) =>
        sql<{ id: string; kind: "message" | "story" }>`
          SELECT id, kind FROM (
            SELECT m.id, 'message' AS kind, m.created_at FROM messages m JOIN conversations c ON c.id = m.conversation_id
            WHERE m.author_id = ${personId} AND c.kind = 'channel' AND m.deleted_at IS NULL
            UNION ALL
            SELECT s.id, 'story', s.created_at FROM stories s WHERE s.author_id = ${personId} AND s.deleted_at IS NULL
          ) x ORDER BY created_at DESC`.pipe(Effect.orDie)

      const banNow = Effect.fnUntraced(function* (personId: PersonId, decisionId: string) {
        const [p] = yield* sql<{ email: string }>`SELECT email FROM people WHERE id = ${personId}`.pipe(Effect.orDie)
        if (p) yield* withBans(banEmail(p.email, null)).pipe(Effect.orDie)
        yield* auth.endSessions(personId)
        yield* connectors.disconnectAll(personId)
        const up = yield* publicOf(personId)
        for (const item of up.slice(0, TOLD_AT_ONCE))
          yield* visibility.withhold({ ...item, authorId: personId }, decisionId)
        const rest = up.slice(TOLD_AT_ONCE).map((i) => i.id)
        if (rest.length > 0)
          yield* sql`
            INSERT INTO withheld (item_id, by, author_id) SELECT x, ${decisionId}, ${personId} FROM unnest(${rest}::text[]) x
            ON CONFLICT DO NOTHING`.pipe(Effect.orDie)
        for (const ch of yield* sql<{ id: ChannelId }>`
          SELECT channel_id AS id FROM channel_members WHERE member_id = ${personId} AND role = 'owner'`.pipe(
          Effect.orDie,
        ))
          yield* channels.close(ch.id, decisionId)
      })

      const unbanNow = Effect.fnUntraced(function* (personId: PersonId, decisionId: string) {
        const [p] = yield* sql<{ email: string }>`SELECT email FROM people WHERE id = ${personId}`.pipe(Effect.orDie)
        if (p) yield* withBans(unbanEmail(p.email)).pipe(Effect.orDie)
        const parked = yield* sql<{ id: ChannelId }>`
          SELECT DISTINCT channel_id AS id FROM parked_channels WHERE decision_id = ${decisionId}`.pipe(Effect.orDie)
        for (const { id } of parked) yield* channels.reopen(id, decisionId)
        const held = yield* sql<{ id: string; story: boolean }>`
          SELECT w.item_id AS id, EXISTS (SELECT 1 FROM stories s WHERE s.id = w.item_id) AS story
          FROM withheld w WHERE w.by = ${decisionId} ORDER BY w.item_id DESC`.pipe(Effect.orDie)
        for (const { id, story } of held.slice(0, TOLD_AT_ONCE))
          yield* visibility.release({ kind: story ? "story" : "message", id, authorId: personId }, decisionId)
        yield* sql`DELETE FROM withheld WHERE by = ${decisionId}`.pipe(Effect.orDie)
      })

      const close = Effect.fnUntraced(function* (c: CaseRow, decisionId: string) {
        if (c.kind === "channel") return yield* channels.close(c.targetId as ChannelId, decisionId)
        const groupId = c.targetId as GroupId
        const moved = yield* groups
          .close(groupId, decisionId)
          .pipe(Effect.catchTags({ NotFound: () => Effect.succeed(null), Forbidden: Effect.die }))
        if (moved) yield* groupMoved(groupId, moved)
      })

      const removeBot = Effect.fnUntraced(function* (botId: BotId) {
        const bot = yield* bots.load(botId)
        if (!bot) return
        yield* botClient(botId).Retire().pipe(dieCluster, Effect.orDie)
        yield* bots.remove(bot.ownerId, botId).pipe(Effect.ignore)
      })

      // ── deciding ──────────────────────────────────────────────────────────────────────────────

      interface Written {
        readonly c: Pick<CaseRow, "id" | "kind" | "targetId" | "subjectId" | "excerpt" | "child">
        readonly action: DecisionAction
        readonly reason: string
        readonly days: number | null
        readonly by: PersonId
        readonly moderator?: boolean
      }
      const write = Effect.fnUntraced(function* ({ c, action, reason, days, by, moderator = false }: Written) {
        const id = newId("dc") as DecisionId
        const t = yield* now
        yield* sql`
          INSERT INTO decisions (id, case_id, subject_id, action, kind, target_id, excerpt, reason, neutral, days, until, by_id, moderator, at)
          VALUES (${id}, ${c.id}, ${c.subjectId}, ${action}, ${c.kind}, ${c.targetId}, ${c.excerpt}, ${reason.trim()}, ${c.child},
                  ${days}, ${days === null ? null : t + days * DAY}, ${by}, ${moderator}, ${t})`
        return id
      })

      /** In the transaction. A ban ends a suspension; the other way round it has to be lifted first. */
      const putSanction = Effect.fnUntraced(function* (
        personId: string,
        kind: "suspended" | "banned",
        days: number | null,
        decisionId: string,
      ) {
        const t = yield* now
        const put = yield* sql`
          INSERT INTO sanctions (person_id, kind, until, decision_id)
          VALUES (${personId}, ${kind}, ${days === null ? null : t + days * DAY}, ${decisionId})
          ON CONFLICT (person_id) DO UPDATE SET kind = EXCLUDED.kind, until = EXCLUDED.until, decision_id = EXCLUDED.decision_id
            WHERE sanctions.kind <> 'banned' RETURNING person_id`
        if (put.length === 0) return yield* new Conflict(known("already-banned"))
      })

      /** Who may be suspended or banned: anyone but the server's owner and oneself. */
      const sanctionable = Effect.fnUntraced(function* (
        me: PersonId,
        owner: PersonId | null,
        subjectId: string | null,
      ) {
        if (subjectId === null || !subjectId.startsWith("p_")) return yield* new Forbidden(known("report-wrong-action"))
        if (subjectId === owner) return yield* new Forbidden(known("report-owner-safe"))
        if (subjectId === me) return yield* new Forbidden(known("report-self"))
        // Held, so that their account can't go in between.
        const there = yield* sql`SELECT 1 FROM people WHERE id = ${subjectId} FOR KEY SHARE`.pipe(Effect.orDie)
        if (there.length === 0) return yield* new Forbidden(known("report-gone"))
        return asPerson(subjectId)
      })

      const reportersOf = (caseId: string) =>
        sql<{
          id: string
        }>`SELECT reporter_id AS id FROM reports WHERE case_id = ${caseId} AND reporter_id IS NOT NULL`.pipe(
          Effect.map((r) => r.map((x) => x.id)),
          Effect.orDie,
        )

      const decide = Effect.fn("Decisions.decide")(function* (me: PersonId, id: ReportCaseId, what: Decide) {
        const { owner } = yield* reports.requireReviewer(me)
        const seen = yield* reports.get(me, id)
        if (!seen.case.canDecide) return yield* new Forbidden(known("report-about-owner"))
        const { action } = what
        if (action === "lift") return yield* new Forbidden(known("report-wrong-action"))
        if (action !== "dismiss" && what.reason.trim() === "") return yield* new Forbidden(known("report-needs-reason"))
        const fits = FITS[action]
        if (fits && !fits.has(seen.case.kind)) return yield* new Forbidden(known("report-wrong-action"))
        const days = action === "suspend" ? what.days : null
        if (action === "suspend" && days === null) return yield* new Forbidden(known("report-wrong-action"))
        if (action === "close" && seen.versions[0]?.id === (yield* workspace.homeGroupId))
          return yield* new Forbidden({ message: "A workspace's Group can't be closed" })
        const takesItem =
          action === "delete" ||
          ((action === "suspend" || action === "ban") && what.deleteItem && FITS.delete!.has(seen.case.kind))

        const { c, decisionId } = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              const [c] = yield* sql<CaseRow>`
                SELECT ${sql.unsafe(CASE_COLUMNS)} FROM report_cases rc WHERE rc.id = ${id} FOR UPDATE`
              if (!c) return yield* new NotFound({ what: "report", id })
              if (c.closedAt !== null) return yield* new Conflict(known("report-closed"))
              if (action === "remove-bot" && !c.authorId?.startsWith("b_"))
                return yield* new Forbidden(known("report-wrong-action"))
              const decisionId = yield* write({ c, action, reason: what.reason, days, by: me })
              if (action === "suspend" || action === "ban")
                yield* putSanction(
                  yield* sanctionable(me, owner, c.subjectId),
                  action === "ban" ? "banned" : "suspended",
                  days,
                  decisionId,
                )
              if (takesItem) yield* stashItem(c).pipe(withSql)
              if (action === "dismiss" && what.madeUp)
                yield* sql`UPDATE reports SET made_up = true WHERE case_id = ${id}`
              yield* sql`UPDATE report_cases SET closed_at = ${yield* now} WHERE id = ${id}`
              return { c, decisionId }
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die))

        yield* Effect.uninterruptible(
          Effect.gen(function* () {
            if (takesItem) yield* removeItem(c, decisionId)
            else yield* visibility.release(itemOf(c), BY_REPORTS)
            if (action === "ban") yield* banNow(asPerson(c.subjectId!), decisionId)
            if (action === "suspend" || action === "ban") yield* tellBots(c.subjectId!)
            if (action === "close") yield* close(c, decisionId)
            if (action === "remove-bot") yield* removeBot(c.authorId as BotId)
            if (action !== "dismiss" && c.subjectId !== null) yield* teller.people([c.subjectId], "decision")
            yield* teller.people(yield* reportersOf(id), action === "dismiss" ? "report-dismissed" : "report-acted")
            yield* teller.moved(id)
          }),
        )
        return yield* reports.get(me, id)
      })

      const decideInGroup = Effect.fn("Decisions.decideInGroup")(function* (
        me: PersonId,
        id: ReportCaseId,
        action: "delete" | "dismiss",
        reason: string,
      ) {
        const seen = yield* reports.requireModerated(me, id)
        if (action === "delete" && reason.trim() === "") return yield* new Forbidden(known("report-needs-reason"))
        const decisionId = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              const done = yield* sql`
                UPDATE report_cases SET group_done_at = ${yield* now}
                WHERE id = ${id} AND closed_at IS NULL AND group_done_at IS NULL RETURNING id`
              if (done.length === 0) return yield* new Conflict(known("report-closed"))
              if (action === "delete") yield* stashItem(seen).pipe(withSql)
              return yield* write({ c: seen, action, reason, days: null, by: me, moderator: true })
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die))
        yield* Effect.uninterruptible(
          Effect.gen(function* () {
            if (action === "delete") {
              yield* removeItem(seen, decisionId)
              if (seen.subjectId !== null) yield* teller.people([seen.subjectId], "decision")
            }
            // The report stays open for the owner, who sees what was done.
            yield* teller.moved(id)
          }),
        )
      })

      const lift = Effect.fnUntraced(function* (personId: PersonId, decisionId: string, t: number) {
        const gone = yield* sql<{ kind: string }>`
          DELETE FROM sanctions WHERE person_id = ${personId} AND decision_id = ${decisionId} RETURNING kind`.pipe(
          Effect.orDie,
        )
        yield* sql`UPDATE decisions SET undone_at = COALESCE(undone_at, ${t}) WHERE id = ${decisionId}`.pipe(
          Effect.orDie,
        )
        // A ban may be over in the table and not yet everywhere, when the server stopped in between.
        yield* unbanNow(personId, decisionId)
        if (gone.length > 0) yield* tellBots(personId)
        yield* teller.changed([personId])
      })

      const sanction = Effect.fn("Decisions.sanction")(function* (
        me: PersonId,
        personId: PersonId,
        action: "suspend" | "ban" | "lift",
        days: SuspendDays | null,
        reason: string,
      ) {
        const { owner } = yield* reports.requireReviewer(me)
        const target = yield* sanctionable(me, owner, personId)
        yield* reports.person(me, target)
        if (action === "suspend" && days === null) return yield* new Forbidden(known("report-wrong-action"))
        const running = yield* standingOf(target).pipe(withSql)
        if (action === "lift" && running === null) return yield* new NotFound({ what: "decision", id: personId })
        const [name] = yield* sql<{
          name: string
        }>`SELECT display_name AS name FROM accounts WHERE id = ${target}`.pipe(Effect.orDie)
        const { caseId, decisionId } = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              // A report of its own, closed from the start: that is where its appeal goes.
              const caseId = newId("rp")
              const t = yield* now
              yield* sql`
                INSERT INTO report_cases (id, kind, target_id, subject_id, author_id, excerpt, opened_at, closed_at)
                VALUES (${caseId}, 'person', ${target}, ${target}, ${target}, ${name!.name}, ${t}, ${t})`
              const c = {
                id: caseId,
                kind: "person",
                targetId: target,
                subjectId: target,
                excerpt: name!.name,
                child: false,
              } as const
              const decisionId = yield* write({ c, action, reason, days: action === "suspend" ? days : null, by: me })
              if (action !== "lift")
                yield* putSanction(
                  target,
                  action === "ban" ? "banned" : "suspended",
                  action === "suspend" ? days : null,
                  decisionId,
                )
              return { caseId, decisionId }
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die))
        yield* Effect.uninterruptible(
          Effect.gen(function* () {
            if (action === "lift") yield* lift(target, running!.decisionId, yield* now)
            if (action === "ban") yield* banNow(target, decisionId)
            if (action !== "lift") yield* tellBots(target)
            yield* teller.people([target], "decision")
            yield* teller.moved(caseId)
          }),
        )
        return yield* reports.person(me, target)
      })

      // ── the appeal ────────────────────────────────────────────────────────────────────────────

      const undo = Effect.fnUntraced(function* (d: DecisionRow) {
        const t = yield* now
        yield* sql`UPDATE decisions SET undone_at = ${t} WHERE id = ${d.id}`.pipe(Effect.orDie)
        if (d.action === "suspend" || d.action === "ban") yield* lift(asPerson(d.subjectId!), d.id, t)
        if (d.action === "close" && d.kind === "channel") yield* channels.reopen(d.targetId as ChannelId, d.id)
        if (d.action === "close" && d.kind === "group") {
          const groupId = d.targetId as GroupId
          const moved = yield* groups.reopen(groupId, d.id).pipe(Effect.catch(() => Effect.succeed(null)))
          if (moved) yield* groupMoved(groupId, moved)
        }
        // The item comes back whenever it went with this decision, a suspension's too.
        if (d.kind === "sticker") {
          const was =
            yield* sql`DELETE FROM withheld WHERE item_id = ${d.targetId} AND by = ${d.id} RETURNING 1 AS x`.pipe(
              Effect.orDie,
            )
          if (was.length > 0) yield* stickers.setRemoved(d.targetId, false)
        }
        if (d.caseId === null) return
        const item = { kind: d.kind, id: d.targetId, authorId: null }
        if (d.kind === "message" && (yield* sql.withTransaction(unstashMessage(d.caseId)).pipe(withSql, Effect.orDie)))
          yield* visibility.show(item)
        if (d.kind === "story" && (yield* sql.withTransaction(unstashStory(d.caseId)).pipe(withSql, Effect.orDie)))
          yield* visibility.show(item)
      })

      const answerAppeal = Effect.fn("Decisions.answerAppeal")(function* (
        me: PersonId,
        id: DecisionId,
        accept: boolean,
        reply: string,
      ) {
        yield* reports.requireReviewer(me)
        const [d] = yield* sql<DecisionRow>`
          SELECT ${sql.unsafe(DECISION_COLUMNS)} FROM decisions d WHERE d.id = ${id} AND d.appeal_at IS NOT NULL`.pipe(
          Effect.orDie,
        )
        if (!d?.caseId) return yield* new NotFound({ what: "decision", id })
        const caseId = d.caseId as ReportCaseId
        const seen = yield* reports.get(me, caseId)
        if (!seen.case.canDecide) return yield* new Forbidden(known("report-about-owner"))
        const done = yield* sql`
          UPDATE decisions SET appeal_accepted = ${accept}, appeal_reply = ${reply.trim()}, answered_at = ${yield* now}
          WHERE id = ${id} AND answered_at IS NULL RETURNING id`.pipe(Effect.orDie)
        if (done.length === 0) return yield* new Conflict(known("report-closed"))
        yield* Effect.uninterruptible(
          Effect.gen(function* () {
            if (accept) yield* undo(d)
            if (d.subjectId !== null) yield* teller.people([d.subjectId], accept ? "appeal-accepted" : "appeal-refused")
            yield* teller.moved(caseId)
          }),
        )
        return yield* reports.get(me, caseId)
      })

      return Decisions.of({ decide, decideInGroup, sanction, answerAppeal })
    }),
  )
}
