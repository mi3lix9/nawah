import {
  Forbidden,
  Invalid,
  type BotGroupPlace,
  type BotId,
  type ConversationId,
  type GroupId,
  NotFound,
  type PersonId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { GroupPermissions } from "../permissions/GroupPermissions.ts"
import { BotService } from "./BotService.ts"

type PlaceSettings = Pick<BotGroupPlace, "mode" | "memberMode" | "limitMode">
export type PlacePatch = Partial<PlaceSettings>

/** A Bot's settings in each Group it is in (`bot_places`, specs/bot-model/SPEC.md §1). No row: "Same as Bot". */
export class BotPlaces extends Context.Service<
  BotPlaces,
  {
    /** The settings that hold in a conversation: its Group's, or null outside a Group and where there are none. */
    at(botId: BotId, conversationId: ConversationId): Effect.Effect<PlaceSettings | null>
    /** Every Group the Bot is in for its owner; for others, those where they hold `ManageBots`. */
    list(me: PersonId, botId: BotId): Effect.Effect<Array<BotGroupPlace>, NotFound | Forbidden>
    /** The owner sets `mode` and `memberMode`; `limitMode` needs `ManageBots` in the Group. Left-out keys stay. */
    set(
      me: PersonId,
      botId: BotId,
      groupId: GroupId,
      patch: PlacePatch,
    ): Effect.Effect<BotGroupPlace, NotFound | Forbidden | Invalid>
  }
>()("@nawah/server/bots/BotPlaces") {
  static readonly layer = Layer.effect(
    BotPlaces,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const bots = yield* BotService
      const permissions = yield* GroupPermissions

      const at = Effect.fn("BotPlaces.at")(function* (botId: BotId, conversationId: ConversationId) {
        const [row] = yield* sql<PlaceSettings>`
          SELECT p.mode, p.member_mode, p.limit_mode FROM bot_places p JOIN conversations c ON c.group_id = p.group_id
          WHERE p.bot_id = ${botId} AND c.id = ${conversationId}`
        return row ?? null
      }, Effect.orDie)

      const rows = (botId: BotId, groupId: GroupId | null) =>
        sql<BotGroupPlace>`
          SELECT m.member_id AS bot_id, g.id AS group_id, g.name AS group_name, p.mode, p.member_mode, p.limit_mode
          FROM group_members m JOIN groups g ON g.id = m.group_id
            LEFT JOIN bot_places p ON p.bot_id = m.member_id AND p.group_id = m.group_id
          WHERE m.member_id = ${botId} AND (${groupId}::text IS NULL OR g.id = ${groupId})
          ORDER BY g.name, g.id LIMIT 200`.pipe(Effect.orDie)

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
        return mine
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
        if ((patch.mode !== undefined || patch.memberMode !== undefined) && ownerId !== me)
          return yield* new Forbidden({ message: "Only the Bot's owner can set its permissions" })
        if (patch.limitMode !== undefined && !limits)
          return yield* new Forbidden({ message: "You need the ManageBots permission to do this" })
        const [before] = yield* rows(botId, groupId)
        if (!before) return yield* new Invalid({ message: "This Bot isn't in the Group" })
        // Each key is written on its own: the owner and an admin may save at the same moment.
        const { mode = null, memberMode = null, limitMode = null } = patch
        yield* sql`
          INSERT INTO bot_places (bot_id, group_id, mode, member_mode, limit_mode)
          VALUES (${botId}, ${groupId}, ${mode}, ${memberMode}, ${limitMode})
          ON CONFLICT (bot_id, group_id) DO UPDATE SET
            mode = CASE WHEN ${patch.mode === undefined} THEN bot_places.mode ELSE EXCLUDED.mode END,
            member_mode = CASE WHEN ${patch.memberMode === undefined} THEN bot_places.member_mode ELSE EXCLUDED.member_mode END,
            limit_mode = CASE WHEN ${patch.limitMode === undefined} THEN bot_places.limit_mode ELSE EXCLUDED.limit_mode END`.pipe(
          Effect.orDie,
        )
        return (yield* rows(botId, groupId))[0] ?? before
      })

      return BotPlaces.of({ at, list, set })
    }),
  )
}
