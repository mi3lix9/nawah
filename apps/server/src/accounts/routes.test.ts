import { it } from "@effect/vitest"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { post, signUp } from "../../scripts/client.ts"
import { baseUrl, Server } from "../../test/httpServer.ts"
import { eventually } from "../../test/support.ts"
import { DELETE_TRIES } from "./AccountDeletion.ts"

const password = "correct horse"
const account = (handle: string) =>
  Effect.flatMap(baseUrl, (url) => signUp(url, { email: `${handle}@test.dev`, password, handle, displayName: "Route" }))
const ask = (body: unknown, token?: string) =>
  Effect.flatMap(baseUrl, (url) => Effect.promise(() => post(url, "/api/account/delete", body, token)))
const said = (r: { status: number; json: unknown }) => [r.status, (r.json as { error: string } | null)?.error]
const exists = (id: string) =>
  Effect.flatMap(SqlClient.SqlClient, (sql) =>
    Effect.map(sql`SELECT 1 FROM people WHERE id = ${id}`, (r) => r.length > 0),
  )

it.layer(Server, { timeout: 120_000 })("POST /api/account/delete", (it) => {
  it.effect("a session needs the password too; a wrong one and no session are told apart", () =>
    Effect.gen(function* () {
      const s = yield* account("with_session")
      expect(said(yield* ask({}, s.token))).toEqual([400, "Invalid"])
      expect(said(yield* ask({ password }))).toEqual([401, "Unauthenticated"])
      expect(said(yield* ask({ password }, "nonsense"))).toEqual([401, "Unauthenticated"])
      expect(said(yield* ask({ password: "wrong horse" }, s.token))).toEqual([401, "WrongPassword"])
      expect(yield* exists(s.person.id)).toBe(true)
      expect((yield* ask({ password }, s.token)).status).toBe(204)
      expect(yield* exists(s.person.id)).toBe(false)
      const url = yield* baseUrl
      const ticket = yield* Effect.promise(() => post(url, "/api/auth/ws-ticket", undefined, s.token))
      expect(ticket.status).toBe(401)
    }),
  )

  it.effect("with email and password alone; an unknown email reads like a wrong password", () =>
    Effect.gen(function* () {
      const s = yield* account("by_email")
      expect(said(yield* ask({ email: "nobody@test.dev", password }))).toEqual([401, "WrongPassword"])
      expect(said(yield* ask({ email: "by_email@test.dev", password: "wrong horse" }))).toEqual([401, "WrongPassword"])
      expect((yield* ask({ email: "BY_EMAIL@test.dev", password })).status).toBe(204)
      expect(yield* eventually(exists(s.person.id), (there) => !there)).toBe(false)
    }),
  )

  it.effect("owning a Group with others is a 409; too many tries are a 429", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const [boss, ben] = [yield* account("boss"), yield* account("ben_r")]
      yield* sql`INSERT INTO groups (id, name, owner_id, created_at) VALUES ('g_r', 'Team', ${boss.person.id}, 1)`
      yield* sql`
        INSERT INTO group_members (group_id, member_id, role, joined_at)
        VALUES ('g_r', ${boss.person.id}, 'owner', 1), ('g_r', ${ben.person.id}, 'member', 1)`
      expect(said(yield* ask({ password }, boss.token))).toEqual([409, "Conflict"])
      for (let i = 1; i < DELETE_TRIES.perAccount; i++) yield* ask({ password: "wrong horse" }, boss.token)
      expect(said(yield* ask({ password }, boss.token))).toEqual([429, "RateLimited"])
    }),
  )
})
