import {
  Forbidden,
  levelAtLeast,
  NotFound,
  type BotId,
  type BotKind,
  type BotLevel,
  type BotPlace,
  type ChatAccess,
  type GuestAccess,
  type UseAccess,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { Privacy } from "./Privacy.ts"

/**
 * What a person may do with a Bot (part C, SPEC permissions §C "Levels"). The first of these that applies:
 * 0. in a workspace, a Bot whose owner is out, or a person who is, is `blocked`: it runs for nobody meanwhile. A place
 *    the Bot's kind has no room for (specs/bot-model/SPEC.md §2) is `none`, for its owner too;
 * 1. the owner is `owner`;
 * 2. a block the owner placed, or the person blocked the owner (part B), is `blocked`, before any grant;
 * 3. a grant to the person, then the highest grant to a Group the person is in. Grants apply only where the place
 *    isn't owner-only (`useAccess` ≠ owner, `chatAccess` ≠ owner, `guestAccess` ≠ off); a `blocked` grant always does;
 * 4. the Bot's default for the place: `user` when "Who can use it" lets the person in, else `none`.
 *
 * Places: `member` (a conversation the Bot is in; `useAccess`, the Group's own one first), `guest` (one it isn't in; `guestAccess`), `chat`
 * (opening a Bot Chat; `chatAccess`).
 */
export class BotAccess extends Context.Service<
  BotAccess,
  {
    /** `groupId`: the Group the place is in, null outside one. NotFound for a Bot that doesn't exist. */
    levelOf(botId: BotId, personId: string, where: BotPlace, groupId: string | null): Effect.Effect<BotLevel, NotFound>
    /** Fails with `Forbidden` unless the level is at least `atLeast` (default `user`). Answers the level. */
    require(
      botId: BotId,
      personId: string,
      where: BotPlace,
      groupId: string | null,
      atLeast?: Exclude<BotLevel, "blocked">,
    ): Effect.Effect<BotLevel, NotFound | Forbidden>
  }
>()("@nawah/server/permissions/BotAccess") {
  static readonly layer = Layer.effect(
    BotAccess,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const privacy = yield* Privacy

      /** The default level of one place: does "Who can use it" let `personId` in? */
      const defaultAllows = (
        bot: { ownerId: string; useAccess: UseAccess; chatAccess: ChatAccess; guestAccess: GuestAccess },
        personId: string,
        where: BotPlace,
      ) =>
        Effect.gen(function* () {
          if (where === "member") return bot.useAccess === "members"
          if (where === "chat") return bot.chatAccess === "everyone"
          switch (bot.guestAccess) {
            case "off":
              return false
            case "everyone":
              return true
            case "contacts":
              return yield* privacy.isContact(bot.ownerId, personId)
            case "groups": {
              const shared = yield* sql`
                SELECT 1 FROM group_members mine JOIN group_members theirs ON theirs.group_id = mine.group_id
                WHERE mine.member_id = ${personId} AND theirs.member_id = ${bot.ownerId} LIMIT 1`.pipe(Effect.orDie)
              return shared.length > 0
            }
          }
        })

      const levelOf = Effect.fn("BotAccess.levelOf")(function* (
        botId: BotId,
        personId: string,
        where: BotPlace,
        groupId: string | null,
      ) {
        const t = yield* now
        const [bot] = yield* sql<{
          ownerId: string
          useAccess: UseAccess
          chatAccess: ChatAccess
          guestAccess: GuestAccess
          kind: BotKind
          homeGroupId: string | null
          allowed: boolean
        }>`
          SELECT b.owner_id, COALESCE(p.use_access, b.use_access) AS use_access, b.chat_access, b.guest_access, b.kind,
                 b.home_group_id,
                 ${workspace.mayAct(sql`b.owner_id`, t)}
                   AND ${personId.startsWith("p_") ? workspace.mayAct(sql`${personId}`, t) : sql`TRUE`} AS allowed
          FROM bots b LEFT JOIN bot_places p ON p.bot_id = b.id AND p.group_id = ${groupId}
          WHERE b.id = ${botId}`.pipe(Effect.orDie)
        if (!bot) return yield* new NotFound({ what: "bot", id: botId })
        if (!bot.allowed) return "blocked" as const satisfies BotLevel
        const open =
          bot.kind === "everywhere" ||
          (bot.kind === "me" ? where === "chat" : where === "member" && groupId === bot.homeGroupId)
        if (!open) return "none" as const satisfies BotLevel
        if (bot.ownerId === personId) return "owner" as const satisfies BotLevel

        // An owner's block (either direction) ends everything, whatever grants exist.
        if (yield* privacy.isBlocked(bot.ownerId, personId)) return "blocked" as const satisfies BotLevel

        // A grant raises someone only where the place isn't owner-only; a `blocked` grant applies everywhere.
        const placeOpen =
          where === "member"
            ? bot.useAccess !== "owner"
            : where === "chat"
              ? bot.chatAccess !== "owner"
              : bot.guestAccess !== "off"

        const [mine] = yield* sql<{ level: "trusted" | "user" | "blocked" }>`
          SELECT level FROM bot_grants WHERE bot_id = ${botId} AND subject_kind = 'person' AND subject_id = ${personId}`.pipe(
          Effect.orDie,
        )
        if (mine && (placeOpen || mine.level === "blocked")) return mine.level

        const groups = yield* sql<{ level: "trusted" | "user" | "blocked" }>`
          SELECT g.level FROM bot_grants g JOIN group_members m ON m.group_id = g.subject_id AND m.member_id = ${personId}
          WHERE g.bot_id = ${botId} AND g.subject_kind = 'group'`.pipe(Effect.orDie)
        const levels = new Set(groups.map((g) => g.level))
        if (placeOpen && levels.has("trusted")) return "trusted" as const satisfies BotLevel
        if (placeOpen && levels.has("user")) return "user" as const satisfies BotLevel
        if (levels.has("blocked")) return "blocked" as const satisfies BotLevel

        return (yield* defaultAllows(bot, personId, where)) ? ("user" as const) : ("none" as const)
      })

      const require_ = Effect.fn("BotAccess.require")(function* (
        botId: BotId,
        personId: string,
        where: BotPlace,
        groupId: string | null,
        atLeast: Exclude<BotLevel, "blocked"> = "user",
      ) {
        const level = yield* levelOf(botId, personId, where, groupId)
        if (!levelAtLeast(level, atLeast)) return yield* new Forbidden({ message: "You can't use this Bot here" })
        return level
      })

      return BotAccess.of({ levelOf, require: require_ })
    }),
  )
}
