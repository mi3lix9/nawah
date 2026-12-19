import { it } from "@effect/vitest"
import type { BotId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { botWorld } from "../../test/bots.ts"
import { person, TestApp } from "../../test/support.ts"
import { BotAccess } from "./BotAccess.ts"

it.layer(TestApp, { timeout: 120_000 })("BotAccess", (it) => {
  it.effect("today: the owner is owner; others are users where the Bot is, and nothing in its Chat", () =>
    Effect.gen(function* () {
      const access = yield* BotAccess
      const w = yield* botWorld()
      const ben = yield* person("ben")
      for (const where of ["member", "guest", "chat"] as const)
        expect(yield* access.levelOf(w.bot.id, w.owner.id, where)).toBe("owner")
      expect(yield* access.levelOf(w.bot.id, ben.id, "member")).toBe("user")
      expect(yield* access.levelOf(w.bot.id, ben.id, "chat")).toBe("none")
      expect(yield* access.levelOf(w.bot.id, ben.id, "guest")).toBe("none")
      expect(yield* access.require(w.bot.id, ben.id, "member")).toBe("user")
      expect((yield* Effect.flip(access.require(w.bot.id, ben.id, "chat")))._tag).toBe("Forbidden")
      expect((yield* Effect.flip(access.require(w.bot.id, ben.id, "member", "trusted")))._tag).toBe("Forbidden")
      yield* access.require(w.bot.id, w.owner.id, "chat", "owner")
    }),
  )

  it.effect("a guest is a user where the Bot's guest access lets them in", () =>
    Effect.gen(function* () {
      const access = yield* BotAccess
      const sql = yield* SqlClient.SqlClient
      const w = yield* botWorld()
      const ben = yield* person("ben")
      yield* sql`UPDATE bots SET guest_access = 'everyone' WHERE id = ${w.bot.id}`
      expect(yield* access.levelOf(w.bot.id, ben.id, "guest")).toBe("user")
      // Guest access is for the places the Bot isn't in; a Bot Chat stays the owner's.
      expect(yield* access.levelOf(w.bot.id, ben.id, "chat")).toBe("none")
    }),
  )

  it.effect("a Bot that isn't there is NotFound", () =>
    Effect.gen(function* () {
      const access = yield* BotAccess
      const ben = yield* person("ben")
      expect((yield* Effect.flip(access.levelOf("b_nope" as BotId, ben.id, "member")))._tag).toBe("NotFound")
    }),
  )
})
