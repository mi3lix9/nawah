import { Forbidden, levelAtLeast, NotFound, type BotId, type BotLevel, type BotPlace } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { guestAllowed } from "../bots/guest.ts"

/**
 * What a person may do with a Bot (part C, SPEC permissions §C "Levels"). Today, by place:
 * - `member` (a conversation the Bot is in): the owner is `owner`, anyone else `user`;
 * - `guest` (a chat or room it isn't in): the owner is `owner`, anyone the Bot's `guestAccess` allows is `user`, others `none`;
 * - `chat` (opening a Bot Chat): the owner is `owner`, anyone else `none`.
 * Part C replaces the bodies with grants, requests and caps; the callers keep asking this.
 */
export class BotAccess extends Context.Service<
  BotAccess,
  {
    /** NotFound for a Bot that doesn't exist. */
    levelOf(botId: BotId, personId: string, where: BotPlace): Effect.Effect<BotLevel, NotFound>
    /** Fails with `Forbidden` unless the level is at least `atLeast` (default `user`). Answers the level. */
    require(
      botId: BotId,
      personId: string,
      where: BotPlace,
      atLeast?: Exclude<BotLevel, "blocked">,
    ): Effect.Effect<BotLevel, NotFound | Forbidden>
  }
>()("@nawah/server/permissions/BotAccess") {
  static readonly layer = Layer.effect(
    BotAccess,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient

      const levelOf = Effect.fn("BotAccess.levelOf")(function* (botId: BotId, personId: string, where: BotPlace) {
        const [bot] = yield* sql<{ ownerId: string; guestOk: boolean }>`
          SELECT b.owner_id, ${guestAllowed(sql, personId)} AS guest_ok FROM bots b WHERE b.id = ${botId}`.pipe(
          Effect.orDie,
        )
        if (!bot) return yield* new NotFound({ what: "bot", id: botId })
        if (bot.ownerId === personId) return "owner" as const satisfies BotLevel
        if (where === "member") return "user" as const satisfies BotLevel
        if (where === "guest" && bot.guestOk) return "user" as const satisfies BotLevel
        return "none" as const satisfies BotLevel
      })

      const require_ = Effect.fn("BotAccess.require")(function* (
        botId: BotId,
        personId: string,
        where: BotPlace,
        atLeast: Exclude<BotLevel, "blocked"> = "user",
      ) {
        const level = yield* levelOf(botId, personId, where)
        if (!levelAtLeast(level, atLeast)) return yield* new Forbidden({ message: "You can't use this Bot here" })
        return level
      })

      return BotAccess.of({ levelOf, require: require_ })
    }),
  )
}
