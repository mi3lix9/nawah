import {
  Forbidden,
  Invalid,
  type Bot,
  type BotGroupPlace,
  type BotId,
  type ConversationId,
  type GroupBot,
  type GroupId,
  NotFound,
  type PersonId,
  turnMode,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { OwnerSettingsRef } from "../config/ownerSettings.ts"
import { GroupPermissions, inGroup as inGroupScope } from "../permissions/GroupPermissions.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { BotService } from "./BotService.ts"
import { lockBots } from "./kinds.ts"

type PlaceSettings = Omit<BotGroupPlace, "botId" | "groupId">
export type PlacePatch = Partial<Omit<PlaceSettings, "groupName">>

/** A Bot's settings in each Group it is in (`bot_places`, specs/bot-model/SPEC.md §1–2). No row: "Same as Bot". */
export class BotPlaces extends Context.Service<
  BotPlaces,
  {
    /** The settings that hold in a conversation: its Group's, or null outside a Group and where there are none. */
    at(botId: BotId, conversationId: ConversationId): Effect.Effect<PlaceSettings | null>
    /** Every Group the Bot is in for its owner; for others, those where they hold `ManageBots`. */
    list(me: PersonId, botId: BotId): Effect.Effect<Array<BotGroupPlace>, NotFound | Forbidden>
    /** `limitMode` needs `ManageBots` in the Group; the owner sets the rest. Left-out keys stay. */
    set(
      me: PersonId,
      botId: BotId,
      groupId: GroupId,
      patch: PlacePatch,
    ): Effect.Effect<BotGroupPlace, NotFound | Forbidden | Invalid>
    /** A Group's Bots for whoever holds `ManageBots` there. */
    inGroup(me: PersonId, groupId: GroupId): Effect.Effect<Array<GroupBot>, NotFound | Forbidden>
  }
>()("@nawah/server/bots/BotPlaces") {
  static readonly layer = Layer.effect(
    BotPlaces,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const bots = yield* BotService
      const permissions = yield* GroupPermissions
      const workspace = yield* Workspace
      const { rules } = yield* OwnerSettingsRef

      const at = Effect.fn("BotPlaces.at")(function* (botId: BotId, conversationId: ConversationId) {
        const [row] = yield* sql<PlaceSettings>`
          SELECT g.name AS group_name, p.mode, p.member_mode, p.limit_mode, p.reply_in, p.use_access, p.instructions
          FROM bot_places p JOIN conversations c ON c.group_id = p.group_id JOIN groups g ON g.id = p.group_id
          WHERE p.bot_id = ${botId} AND c.id = ${conversationId}`
        return row ?? null
      }, Effect.orDie)

      const rows = (botId: BotId, groupId: GroupId | null) =>
        sql<BotGroupPlace>`
          SELECT m.member_id AS bot_id, g.id AS group_id, g.name AS group_name, p.mode, p.member_mode, p.limit_mode,
                 p.reply_in, p.use_access, COALESCE(p.instructions, '') AS instructions
          FROM group_members m JOIN groups g ON g.id = m.group_id
            LEFT JOIN bot_places p ON p.bot_id = m.member_id AND p.group_id = m.group_id
          WHERE m.member_id = ${botId} AND (${groupId}::text IS NULL OR g.id = ${groupId})
            AND ${workspace.groupShown(sql`g.id`)}
          ORDER BY g.name, g.id LIMIT 200`.pipe(Effect.orDie)

      /** What the owner tells the Bot stays between them. */
      const seenBy = (me: PersonId, ownerId: PersonId, place: BotGroupPlace): BotGroupPlace =>
        me === ownerId ? place : { ...place, instructions: "" }

      const manages = (me: PersonId, groupId: GroupId) =>
        permissions.forGroup(groupId, me).pipe(Effect.map((held) => held.includes("ManageBots")))

      const ownerOf = Effect.fnUntraced(function* (botId: BotId) {
        const bot = yield* bots.load(botId)
        if (!bot) return yield* new NotFound({ what: "bot", id: botId })
        return bot.ownerId
      })

      const list = Effect.fn("BotPlaces.list")(function* (me: PersonId, botId: BotId) {
        const ownerId = yield* ownerOf(botId)
        const all = yield* rows(botId, null)
        if (ownerId === me) return [...all]
        const mine = yield* Effect.filter(all, (p) => manages(me, p.groupId))
        if (mine.length === 0) return yield* new Forbidden({ message: "This Bot isn't yours" })
        return mine.map((p) => seenBy(me, ownerId, p))
      })

      const set = Effect.fn("BotPlaces.set")(function* (
        me: PersonId,
        botId: BotId,
        groupId: GroupId,
        patch: PlacePatch,
      ) {
        const ownerId = yield* ownerOf(botId)
        const limits = yield* manages(me, groupId)
        if (ownerId !== me && !limits) return yield* new Forbidden({ message: "This Bot isn't yours" })
        const { limitMode = null, ...owners } = patch
        if (Object.values(owners).some((v) => v !== undefined) && ownerId !== me)
          return yield* new Forbidden({ message: "Only the Bot's owner can change this" })
        if (patch.limitMode !== undefined && !limits)
          return yield* new Forbidden({ message: "You need the ManageBots permission to do this" })
        // Each key is written on its own: the owner and an admin may save at the same moment.
        const { mode = null, memberMode = null, replyIn = null, useAccess = null, instructions = "" } = owners
        const write = sql`
          INSERT INTO bot_places (bot_id, group_id, mode, member_mode, limit_mode, reply_in, use_access, instructions)
          VALUES (${botId}, ${groupId}, ${mode}, ${memberMode}, ${limitMode}, ${replyIn}, ${useAccess}, ${instructions})
          ON CONFLICT (bot_id, group_id) DO UPDATE SET
            mode = CASE WHEN ${patch.mode === undefined} THEN bot_places.mode ELSE EXCLUDED.mode END,
            member_mode = CASE WHEN ${patch.memberMode === undefined} THEN bot_places.member_mode ELSE EXCLUDED.member_mode END,
            limit_mode = CASE WHEN ${patch.limitMode === undefined} THEN bot_places.limit_mode ELSE EXCLUDED.limit_mode END,
            reply_in = CASE WHEN ${patch.replyIn === undefined} THEN bot_places.reply_in ELSE EXCLUDED.reply_in END,
            use_access = CASE WHEN ${patch.useAccess === undefined} THEN bot_places.use_access ELSE EXCLUDED.use_access END,
            instructions = CASE WHEN ${patch.instructions === undefined} THEN bot_places.instructions ELSE EXCLUDED.instructions END`
        // Under the Bot's lock, so what is chosen for its stay can't outlive one that ends at the same moment.
        const place = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* lockBots(sql, botId)
              if ((yield* rows(botId, groupId)).length === 0)
                return yield* new Invalid({ message: "This Bot isn't in the Group" })
              yield* write
              return (yield* rows(botId, groupId))[0]!
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die))
        return seenBy(me, ownerId, place)
      })

      const inGroup = Effect.fn("BotPlaces.inGroup")(function* (me: PersonId, groupId: GroupId) {
        yield* permissions.require(inGroupScope(groupId), me, "ManageBots")
        const found = yield* sql<
          Omit<GroupBot, "groupId" | "modes"> &
            Pick<BotGroupPlace, "mode" | "memberMode"> &
            Pick<Bot, "runtimeMode" | "levelCaps">
        >`
          SELECT b.id AS bot_id, a.handle, a.display_name, a.photo_updated_at, b.owner_id, o.display_name AS owner_name, b.kind,
                 b.runtime_mode, b.level_caps, p.mode, p.member_mode, p.limit_mode
          FROM group_members m JOIN bots b ON b.id = m.member_id JOIN accounts a ON a.id = b.id
            JOIN accounts o ON o.id = b.owner_id
            LEFT JOIN bot_places p ON p.bot_id = b.id AND p.group_id = m.group_id
          WHERE m.group_id = ${groupId} ORDER BY a.handle LIMIT 200`.pipe(Effect.orDie)
        return found.map(({ runtimeMode, levelCaps, mode, memberMode, ...bot }): GroupBot => {
          const place = { mode, memberMode, limitMode: bot.limitMode }
          const as = (level: "owner" | "trusted" | "user") =>
            turnMode({
              bot: { runtimeMode, levelCaps },
              level,
              place,
              outside: false,
              outsidePerson: false,
              serverMax: rules.botMaxAccess,
            }).mode
          return { ...bot, groupId, modes: { owner: as("owner"), trusted: as("trusted"), user: as("user") } }
        })
      })

      return BotPlaces.of({ at, list, set, inGroup })
    }),
  )
}
