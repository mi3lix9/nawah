import { it } from "@effect/vitest"
import type { BotId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { botWorld } from "../../test/bots.ts"
import { groupWith, person, TestApp } from "../../test/support.ts"
import { GroupService } from "../groups/GroupService.ts"
import { BotAccess } from "./BotAccess.ts"

it.layer(TestApp, { timeout: 120_000 })("BotAccess", (it) => {
  it.effect("the defaults: the owner is owner; others are users where the Bot is, and nothing in its Chat", () =>
    Effect.gen(function* () {
      const access = yield* BotAccess
      const w = yield* botWorld()
      const ben = yield* person("ben")
      for (const where of ["member", "guest", "chat"] as const)
        expect(yield* access.levelOf(w.bot.id, w.owner.id, where, null)).toBe("owner")
      expect(yield* access.levelOf(w.bot.id, ben.id, "member", null)).toBe("user")
      expect(yield* access.levelOf(w.bot.id, ben.id, "chat", null)).toBe("none")
      expect(yield* access.levelOf(w.bot.id, ben.id, "guest", null)).toBe("none")
      expect(yield* access.require(w.bot.id, ben.id, "member", null)).toBe("user")
      expect((yield* Effect.flip(access.require(w.bot.id, ben.id, "chat", null)))._tag).toBe("Forbidden")
      expect((yield* Effect.flip(access.require(w.bot.id, ben.id, "member", null, "trusted")))._tag).toBe("Forbidden")
      yield* access.require(w.bot.id, w.owner.id, "chat", null, "owner")
    }),
  )

  it.effect("a guest is a user where the Bot's guest access lets them in", () =>
    Effect.gen(function* () {
      const access = yield* BotAccess
      const sql = yield* SqlClient.SqlClient
      const w = yield* botWorld()
      const ben = yield* person("ben")
      yield* sql`UPDATE bots SET guest_access = 'everyone' WHERE id = ${w.bot.id}`
      expect(yield* access.levelOf(w.bot.id, ben.id, "guest", null)).toBe("user")
      // Guest access is for the places the Bot isn't in; a Bot Chat stays the owner's.
      expect(yield* access.levelOf(w.bot.id, ben.id, "chat", null)).toBe("none")
    }),
  )

  it.effect("a Bot that isn't there is NotFound", () =>
    Effect.gen(function* () {
      const access = yield* BotAccess
      const ben = yield* person("ben")
      expect((yield* Effect.flip(access.levelOf("b_nope" as BotId, ben.id, "member", null)))._tag).toBe("NotFound")
    }),
  )

  const grant = (botId: string, kind: "person" | "group", subjectId: string, level: string) =>
    Effect.flatMap(
      Effect.service(SqlClient.SqlClient),
      (sql) => sql`
        INSERT INTO bot_grants (bot_id, subject_kind, subject_id, level, "by", created_at)
        VALUES (${botId}, ${kind}, ${subjectId}, ${level}, 'p_owner', 0)`,
    )

  it.effect("Who can use it: each place has its own default, and a grant beats it", () =>
    Effect.gen(function* () {
      const access = yield* BotAccess
      const sql = yield* SqlClient.SqlClient
      const w = yield* botWorld()
      const ben = yield* person("ben")
      const level = (where: "member" | "guest" | "chat") => access.levelOf(w.bot.id, ben.id, where, null)

      yield* sql`UPDATE bots SET use_access = 'owner' WHERE id = ${w.bot.id}`
      expect(yield* level("member")).toBe("none")
      yield* sql`UPDATE bots SET use_access = 'granted' WHERE id = ${w.bot.id}`
      expect(yield* level("member")).toBe("none")
      yield* grant(w.bot.id, "person", ben.id, "trusted")
      expect(yield* level("member")).toBe("trusted")
      // A grant applies in a place only where that place's setting isn't owner-only.
      expect(yield* level("guest")).toBe("none")
      expect(yield* level("chat")).toBe("none")
      yield* sql`UPDATE bots SET guest_access = 'groups', chat_access = 'granted' WHERE id = ${w.bot.id}`
      expect(yield* level("guest")).toBe("trusted")
      expect(yield* level("chat")).toBe("trusted")
      yield* sql`UPDATE bots SET guest_access = 'off', chat_access = 'owner' WHERE id = ${w.bot.id}`
      yield* sql`UPDATE bots SET chat_access = 'granted' WHERE id = ${w.bot.id}`
      expect(yield* access.require(w.bot.id, ben.id, "chat", null, "trusted")).toBe("trusted")
      expect((yield* Effect.flip(access.require(w.bot.id, ben.id, "chat", null, "owner")))._tag).toBe("Forbidden")

      const other = yield* person("other")
      expect(yield* access.levelOf(w.bot.id, other.id, "chat", null)).toBe("none")
      yield* sql`UPDATE bots SET chat_access = 'everyone' WHERE id = ${w.bot.id}`
      expect(yield* access.levelOf(w.bot.id, other.id, "chat", null)).toBe("user")
      // "everyone" for Bot Chats says nothing about being in a conversation or a guest.
      expect(yield* access.levelOf(w.bot.id, other.id, "guest", null)).toBe("none")

      // `contacts` guest access: Contacts arrive with part B; until then nobody is one.
      yield* sql`UPDATE bots SET guest_access = 'contacts' WHERE id = ${w.bot.id}`
      expect(yield* access.levelOf(w.bot.id, other.id, "guest", null)).toBe("none")
    }),
  )

  it.effect("grants: a person's beats their Groups'; the highest Group wins; only members count; blocked ends it", () =>
    Effect.gen(function* () {
      const access = yield* BotAccess
      const sql = yield* SqlClient.SqlClient
      const w = yield* botWorld()
      yield* sql`UPDATE bots SET use_access = 'granted' WHERE id = ${w.bot.id}`
      const a = yield* groupWith(["x1", "ben"])
      const b = yield* groupWith(["x2"])
      const c = yield* groupWith(["x3"])
      const ben = a.people[1]!
      const groups = yield* GroupService
      yield* groups.join(ben.id, (yield* groups.createInvite(b.owner.id, b.group.id, 3_600_000, null)).code)
      const level = () => access.levelOf(w.bot.id, ben.id, "member", null)
      yield* grant(w.bot.id, "group", c.group.id, "trusted")
      expect(yield* level()).toBe("none")
      yield* grant(w.bot.id, "group", a.group.id, "user")
      expect(yield* level()).toBe("user")
      yield* grant(w.bot.id, "group", b.group.id, "trusted")
      expect(yield* level()).toBe("trusted")
      yield* grant(w.bot.id, "person", ben.id, "user")
      expect(yield* level()).toBe("user")
      yield* sql`UPDATE bot_grants SET level = 'blocked' WHERE bot_id = ${w.bot.id} AND subject_id = ${ben.id}`
      expect(yield* level()).toBe("blocked")
      expect((yield* Effect.flip(access.require(w.bot.id, ben.id, "member", null)))._tag).toBe("Forbidden")
      // A Group's own `blocked` only applies when no other Group grant is better.
      yield* sql`DELETE FROM bot_grants WHERE bot_id = ${w.bot.id} AND subject_kind = 'person'`
      yield* sql`UPDATE bot_grants SET level = 'blocked' WHERE bot_id = ${w.bot.id} AND subject_id = ${b.group.id}`
      expect(yield* level()).toBe("user")
      yield* sql`DELETE FROM bot_grants WHERE bot_id = ${w.bot.id} AND subject_id = ${a.group.id}`
      expect(yield* level()).toBe("blocked")
    }),
  )

  it.effect("an owner's block ends every grant, in either direction", () =>
    Effect.gen(function* () {
      const access = yield* BotAccess
      const sql = yield* SqlClient.SqlClient
      const w = yield* botWorld()
      const ben = yield* person("ben")
      const cat = yield* person("cat")
      yield* grant(w.bot.id, "person", ben.id, "trusted")
      yield* grant(w.bot.id, "person", cat.id, "trusted")
      expect(yield* access.levelOf(w.bot.id, ben.id, "member", null)).toBe("trusted")
      yield* sql`INSERT INTO blocks (person_id, blocked_id, created_at) VALUES (${w.owner.id}, ${ben.id}, 0)`
      yield* sql`INSERT INTO blocks (person_id, blocked_id, created_at) VALUES (${cat.id}, ${w.owner.id}, 0)`
      expect(yield* access.levelOf(w.bot.id, ben.id, "member", null)).toBe("blocked")
      expect(yield* access.levelOf(w.bot.id, cat.id, "member", null)).toBe("blocked")
    }),
  )

  it.effect("a grant doesn't open an owner-only place, but a blocked grant always applies", () =>
    Effect.gen(function* () {
      const access = yield* BotAccess
      const sql = yield* SqlClient.SqlClient
      const w = yield* botWorld()
      const ben = yield* person("ben")
      yield* sql`UPDATE bots SET use_access = 'owner' WHERE id = ${w.bot.id}`
      yield* grant(w.bot.id, "person", ben.id, "trusted")
      expect(yield* access.levelOf(w.bot.id, ben.id, "member", null)).toBe("none")
      yield* sql`UPDATE bot_grants SET level = 'blocked' WHERE bot_id = ${w.bot.id}`
      for (const where of ["member", "guest", "chat"] as const)
        expect(yield* access.levelOf(w.bot.id, ben.id, where, null)).toBe("blocked")
    }),
  )
})
