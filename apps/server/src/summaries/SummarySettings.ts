import {
  Conflict,
  Forbidden,
  Invalid,
  NotFound,
  type BotId,
  type ConversationId,
  type GroupId,
  type GroupSummaries,
  type MySummaries,
  type PersonId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { BotService } from "../bots/BotService.ts"
import { OwnerSettingsRef } from "../config/ownerSettings.ts"
import { memberPersons } from "../groups/membership.ts"
import { GroupPermissions } from "../permissions/GroupPermissions.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { READER_COLUMNS, readerJoins, type Reader } from "./shared.ts"
import { SummaryEvents } from "./SummaryEvents.ts"

export type GroupSummariesPatch = {
  readonly [K in "enabled" | "minMessages" | "perDay" | "followUps" | "adminOff"]?: GroupSummaries[K] | undefined
}
type Choices = Pick<MySummaries, "topics" | "nowLine" | "dailyStory">
export type ChoicesPatch = { readonly [K in keyof Choices]?: Choices[K] | undefined }

const OFF = "Bot summaries are off on this server"

/**
 * Who reads a Group for summaries, and what each member wants to see of it (specs/bot-summaries/SPEC.md "Settings").
 * `NAWAH_SUMMARIES=off` holds here: with it nothing is read, answered or changed, and every other service asks this one.
 */
export class SummarySettings extends Context.Service<
  SummarySettings,
  {
    /** False: `NAWAH_SUMMARIES=off`. */
    readonly on: boolean
    /** The Bot that reads this conversation now; null when none does, or summaries are off. */
    readerOf(conversationId: ConversationId): Effect.Effect<Reader | null>
    /** Its settings in each Group the Bot is in, for its owner; for others, only the Groups where they hold `ManageBots`. */
    list(me: PersonId, botId: BotId): Effect.Effect<Array<GroupSummaries>, NotFound | Forbidden>
    /**
     * `adminOff` needs `ManageBots` and holds for the whole Group: it turns off whichever Bot reads it, and lifting it
     * turns nothing back on. The rest is the owner's. Conflict when another Bot reads the Group.
     */
    set(
      me: PersonId,
      botId: BotId,
      groupId: GroupId,
      patch: GroupSummariesPatch,
    ): Effect.Effect<GroupSummaries, NotFound | Forbidden | Invalid | Conflict>
    /** What a member may know, with their own choices; null when no Bot reads the Group. */
    mine(me: PersonId, groupId: GroupId): Effect.Effect<MySummaries | null, NotFound | Forbidden>
    setMine(
      me: PersonId,
      groupId: GroupId,
      patch: ChoicesPatch,
    ): Effect.Effect<MySummaries, NotFound | Forbidden | Invalid>
    /** My choices in a Group; everything is on until I turn it off. */
    choices(me: PersonId, groupId: GroupId): Effect.Effect<Choices>
    /** The Bots with a reading or a follow-up waiting or running in this Group: they hear of a change of its settings. */
    working(groupId: GroupId): Effect.Effect<Array<BotId>>
  }
>()("@nawah/server/summaries/SummarySettings") {
  static readonly layer = Layer.effect(
    SummarySettings,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const bots = yield* BotService
      const permissions = yield* GroupPermissions
      const workspace = yield* Workspace
      const events = yield* SummaryEvents
      const { rules } = yield* OwnerSettingsRef
      const on = rules.summaries !== "off"

      const readerOf = Effect.fn("SummarySettings.readerOf")(function* (conversationId: ConversationId) {
        if (!on) return null
        const [row] = yield* sql<Reader>`
          SELECT ${sql.unsafe(READER_COLUMNS)} FROM conversations c ${readerJoins(sql)}
          WHERE c.id = ${conversationId}`.pipe(Effect.orDie)
        return row && (yield* workspace.shows(row.groupId)) ? row : null
      })

      const rows = (botId: BotId, groupId: GroupId | null) =>
        sql<GroupSummaries>`
          SELECT m.member_id AS bot_id, g.id AS group_id, COALESCE(p.summaries, false) AS enabled,
                 COALESCE(p.summaries_min, 30) AS min_messages, COALESCE(p.summaries_per_day, 10) AS per_day,
                 COALESCE(p.summaries_follow_ups, true) AS follow_ups, g.summaries_off AS admin_off
          FROM group_members m JOIN groups g ON g.id = m.group_id
            LEFT JOIN bot_places p ON p.bot_id = m.member_id AND p.group_id = m.group_id
          WHERE m.member_id = ${botId} AND (${groupId}::text IS NULL OR g.id = ${groupId})
          ORDER BY g.name, g.id LIMIT 200`.pipe(
          Effect.orDie,
          Effect.flatMap(Effect.filter((r) => workspace.shows(r.groupId))),
        )

      const manages = (me: PersonId, groupId: GroupId) =>
        permissions.forGroup(groupId, me).pipe(Effect.map((held) => held.includes("ManageBots")))

      const ownerOf = Effect.fnUntraced(function* (botId: BotId) {
        const bot = yield* bots.load(botId)
        if (!bot) return yield* new NotFound({ what: "bot", id: botId })
        return bot.ownerId
      })

      const list = Effect.fn("SummarySettings.list")(function* (me: PersonId, botId: BotId) {
        const ownerId = yield* ownerOf(botId)
        const all = on ? yield* rows(botId, null) : []
        if (ownerId === me) return all
        const managed = yield* Effect.filter(all, (p) => manages(me, p.groupId))
        if (managed.length === 0) return yield* new Forbidden({ message: "This Bot isn't yours" })
        return managed
      })

      const tellGroup = (groupId: GroupId) =>
        memberPersons(sql, groupId).pipe(
          Effect.flatMap(
            Effect.forEach((p) => events.publish(p, { _tag: "Changed", what: "group-settings" }), { discard: true }),
          ),
        )

      const set = Effect.fn("SummarySettings.set")(function* (
        me: PersonId,
        botId: BotId,
        groupId: GroupId,
        patch: GroupSummariesPatch,
      ) {
        if (!on) return yield* new Forbidden({ message: OFF })
        const ownerId = yield* ownerOf(botId)
        const { adminOff, ...owners } = patch
        const admin = yield* manages(me, groupId)
        if (ownerId !== me && !admin) return yield* new Forbidden({ message: "This Bot isn't yours" })
        if (Object.values(owners).some((v) => v !== undefined) && ownerId !== me)
          return yield* new Forbidden({ message: "Only the Bot's owner can change this" })
        if (adminOff !== undefined && !admin)
          return yield* new Forbidden({ message: "You need the ManageBots permission to do this" })
        // The owner turns it on for a Group they are in; turning it off needs nothing.
        if (owners.enabled === true) yield* permissions.requireMember(groupId, me)
        const saved = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              // One change of a Group's summaries at a time: an admin's off and another Bot's on can't cross.
              // NO KEY: a reading being claimed holds the Bot's place and needs the Group for its foreign key.
              yield* sql`SELECT 1 FROM groups WHERE id = ${groupId} FOR NO KEY UPDATE`
              if (adminOff !== undefined) {
                yield* sql`UPDATE groups SET summaries_off = ${adminOff} WHERE id = ${groupId}`
                if (adminOff)
                  yield* sql`UPDATE bot_places SET summaries = false WHERE group_id = ${groupId} AND summaries`
              }
              const [before] = yield* rows(botId, groupId)
              if (!before) return yield* new Invalid({ message: "This Bot isn't in the Group" })
              if (owners.enabled === true) {
                if (before.adminOff)
                  return yield* new Forbidden({ message: "An admin turned summaries off in this Group" })
                const [other] = yield* sql<{ name: string }>`
                  SELECT a.display_name AS name FROM bot_places p JOIN accounts a ON a.id = p.bot_id
                  WHERE p.group_id = ${groupId} AND p.summaries AND p.bot_id <> ${botId}`
                if (other)
                  return yield* new Conflict({
                    message: `${other.name} already reads this Group. Its owner or an admin has to turn that off first`,
                  })
              }
              const next = {
                enabled: owners.enabled ?? before.enabled,
                minMessages: owners.minMessages ?? before.minMessages,
                perDay: owners.perDay ?? before.perDay,
                followUps: owners.followUps ?? before.followUps,
              }
              yield* sql`
                INSERT INTO bot_places (bot_id, group_id, summaries, summaries_min, summaries_per_day, summaries_follow_ups)
                VALUES (${botId}, ${groupId}, ${next.enabled}, ${next.minMessages}, ${next.perDay}, ${next.followUps})
                ON CONFLICT (bot_id, group_id) DO UPDATE SET
                  summaries = EXCLUDED.summaries, summaries_min = EXCLUDED.summaries_min,
                  summaries_per_day = EXCLUDED.summaries_per_day, summaries_follow_ups = EXCLUDED.summaries_follow_ups`
              return { ...before, ...next } satisfies GroupSummaries
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die))
        yield* tellGroup(groupId)
        return saved
      })

      const choices = Effect.fn("SummarySettings.choices")(function* (me: PersonId, groupId: GroupId) {
        const [row] = yield* sql<Choices>`
          SELECT topics, now_line, daily_story FROM summary_choices
          WHERE person_id = ${me} AND group_id = ${groupId}`.pipe(Effect.orDie)
        return row ?? { topics: true, nowLine: true, dailyStory: true }
      })

      const mine = Effect.fn("SummarySettings.mine")(function* (me: PersonId, groupId: GroupId) {
        yield* permissions.requireMember(groupId, me)
        if (!on || !(yield* workspace.shows(groupId))) return null
        const [reader] = yield* sql<Pick<MySummaries, "botId" | "botName" | "ownerName" | "followUps">>`
          SELECT b.id AS bot_id, ba.display_name AS bot_name, bo.display_name AS owner_name,
                 bp.summaries_follow_ups AS follow_ups
          FROM bot_places bp JOIN groups g ON g.id = bp.group_id AND NOT g.summaries_off
            JOIN bots b ON b.id = bp.bot_id JOIN accounts ba ON ba.id = b.id JOIN accounts bo ON bo.id = b.owner_id
            JOIN group_members m ON m.group_id = g.id AND m.member_id = b.id
          WHERE bp.group_id = ${groupId} AND bp.summaries`.pipe(Effect.orDie)
        return reader ? { groupId, ...reader, ...(yield* choices(me, groupId)) } : null
      })

      const setMine = Effect.fn("SummarySettings.setMine")(function* (
        me: PersonId,
        groupId: GroupId,
        patch: ChoicesPatch,
      ) {
        if (!on) return yield* new Forbidden({ message: OFF })
        const now = yield* mine(me, groupId)
        if (now === null) return yield* new Invalid({ message: "No Bot reads this Group for summaries" })
        const next: Choices = {
          topics: patch.topics ?? now.topics,
          nowLine: patch.nowLine ?? now.nowLine,
          dailyStory: patch.dailyStory ?? now.dailyStory,
        }
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql`
                INSERT INTO summary_choices (person_id, group_id, topics, now_line, daily_story)
                VALUES (${me}, ${groupId}, ${next.topics}, ${next.nowLine}, ${next.dailyStory})
                ON CONFLICT (person_id, group_id) DO UPDATE SET
                  topics = EXCLUDED.topics, now_line = EXCLUDED.now_line, daily_story = EXCLUDED.daily_story`
              if (!next.topics)
                yield* sql`
                  DELETE FROM private_messages WHERE person_id = ${me} AND kind = 'topics'
                    AND conversation_id IN (SELECT id FROM conversations WHERE group_id = ${groupId})`
            }),
          )
          .pipe(Effect.orDie)
        yield* events.publish(me, { _tag: "Changed", what: "group-settings" })
        return { ...now, ...next }
      })

      const working = Effect.fn("SummarySettings.working")(function* (groupId: GroupId) {
        const rows = yield* sql<{ botId: BotId }>`
          SELECT DISTINCT t.bot_id FROM bot_turns t JOIN conversations c ON c.id = t.conversation_id
          WHERE c.group_id = ${groupId} AND t.summary_kind IS NOT NULL
            AND t.state IN ('queued', 'starting', 'running', 'awaiting-approval')`
        return rows.map((r) => r.botId)
      }, Effect.orDie)

      return SummarySettings.of({ on, readerOf, list, set, mine, setMine, choices, working })
    }),
  )
}
