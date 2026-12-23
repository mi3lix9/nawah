import { BunHttpServer } from "@effect/platform-bun"
import { it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { connect } from "../../test/connections.ts"
import { freshDatabaseUrl, groupWith, testAppOn } from "../../test/support.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { ConnectionRoutes } from "./routes.ts"
import { validVisitor } from "./webChat.ts"

/** One start of the server on this database; `secret` is its `WEB_CHAT_SECRET`. */
const started = <A>(url: string, use: Effect.Effect<A, unknown, any>, secret?: string) =>
  use.pipe(
    Effect.scoped,
    Effect.provide(
      HttpRouter.serve(ConnectionRoutes).pipe(
        Layer.provideMerge(BunHttpServer.layer({ port: 0 })),
        Layer.provideMerge(
          testAppOn(url, PhotoStore.layerMemory, secret === undefined ? {} : { inbound: { visitorSecret: secret } }),
        ),
      ),
      { local: true },
    ),
  ) as Effect.Effect<A>

const request = (path: string, init?: RequestInit) =>
  Effect.gen(function* () {
    const { address } = yield* HttpServer.HttpServer
    const res = yield* Effect.promise(() => fetch(HttpServer.formatAddress(address).replace(/\/$/, "") + path, init))
    return { status: res.status, json: (yield* Effect.promise(() => res.json())) as any }
  })
const say = (chat: string, visitor?: string) =>
  request(`/api/chat/${chat}/messages`, { method: "POST", body: JSON.stringify({ text: "Hello", visitor }) })
const read = (chat: string, visitor: string) => request(`/api/chat/${chat}/messages?visitor=${visitor}`)

const openChat = Effect.gen(function* () {
  const {
    people: [ann],
    group,
    rooms: [room],
  } = yield* groupWith(["ann"])
  return (yield* connect(ann!.id, group.id, room!.id, "web-chat")).id
})
const kept = Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
  Effect.map(sql<{ s: string | null }>`SELECT web_chat_secret AS s FROM server_state`, (r) => r[0]!.s),
)

it.live(
  "without WEB_CHAT_SECRET a visitor's chat outlives a restart, and no other server knows them",
  () =>
    Effect.gen(function* () {
      const url = yield* freshDatabaseUrl
      const { chat, visitor } = yield* started(
        url,
        Effect.gen(function* () {
          const chat = yield* openChat
          // The first visitors, all at once: one secret signs for all.
          const all = yield* Effect.all([say(chat), say(chat), say(chat)], { concurrency: 3 })
          for (const { json } of all) expect((yield* read(chat, json.visitor)).status).toBe(200)
          return { chat, visitor: all[0]!.json.visitor as string }
        }),
      )
      yield* started(
        url,
        Effect.gen(function* () {
          expect((yield* read(chat, visitor)).json.messages).toHaveLength(1)
          expect((yield* say(chat, visitor)).status).toBe(200)
          expect(validVisitor((yield* kept)!, chat, visitor)).toBe(true)
        }),
      )
      yield* started(
        yield* freshDatabaseUrl,
        Effect.gen(function* () {
          yield* openChat
          yield* say(yield* openChat)
          expect(validVisitor((yield* kept)!, chat, visitor)).toBe(false)
        }),
      )
    }),
  120_000,
)

it.live(
  "WEB_CHAT_SECRET wins over the kept one, and is itself never kept",
  () =>
    Effect.gen(function* () {
      const url = yield* freshDatabaseUrl
      const { chat, visitor } = yield* started(
        url,
        Effect.gen(function* () {
          const chat = yield* openChat
          return { chat, visitor: (yield* say(chat)).json.visitor as string }
        }),
      )
      yield* started(
        url,
        Effect.gen(function* () {
          const before = yield* kept
          expect((yield* read(chat, visitor)).status).toBe(401)
          expect(validVisitor("from-the-environment", chat, (yield* say(chat)).json.visitor)).toBe(true)
          expect(yield* kept).toBe(before)
        }),
        "from-the-environment",
      )
    }),
  120_000,
)
