import { BunServices } from "@effect/platform-bun"
import { PgClient, PgMigrator } from "@effect/sql-pg"
import { it } from "@effect/vitest"
import { Effect, Redacted } from "effect"
import { Migrator, SqlClient } from "effect/sql"
import { expect, inject } from "vitest"
import { migrations } from "./index.ts"

const db = (url: string) => PgClient.layer({ url: Redacted.make(url), maxConnections: 1 })

const freshDb = Effect.gen(function* () {
  const name = `m_${Math.random().toString(36).slice(2, 10)}`
  yield* (yield* SqlClient.SqlClient).unsafe(`CREATE DATABASE ${name}`)
  const uri = new URL(inject("pgUri"))
  uri.pathname = `/${name}`
  return uri.toString()
}).pipe(Effect.provide(db(inject("pgUri"))))

const migrate = (url: string, before?: string) =>
  PgMigrator.run({
    loader: Migrator.fromRecord(
      Object.fromEntries(Object.entries(migrations).filter(([k]) => before === undefined || k < before)) as never,
    ),
  }).pipe(Effect.provide(BunServices.layer), Effect.provide(db(url)))

it.effect("0058 finds the files and links already sent, and 0059 leaves every Chat accepted", () =>
  Effect.gen(function* () {
    const url = yield* freshDb
    yield* migrate(url, "0058")
    const bodies = {
      plain: "no link",
      link: "see https://nawah.test/a",
      code: "run `curl https://nawah.test` now",
      fence: "```\nhttps://nawah.test\n```",
      both: "`x` then https://nawah.test and `y`",
      http: "http://nawah.test",
    }
    yield* Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      yield* sql`INSERT INTO conversations (id, kind, pair_key, created_at) VALUES ('c_1', 'chat', 'p_1:p_2', 1)`
      let seq = 0
      const add = (id: string, body: string, content: object | null = null) =>
        sql`INSERT INTO messages (id, conversation_id, seq, author_id, body, content, created_at)
            VALUES (${id}, 'c_1', ${++seq}, 'p_1', ${body}, ${content === null ? null : JSON.stringify(content)}::jsonb, 1)`
      for (const [id, body] of Object.entries(bodies)) yield* add(id, body)
      for (const kind of ["image", "video", "audio", "voice", "file"]) {
        yield* sql`INSERT INTO media (id, uploader_id, kind, content_type, name, size, storage_key, created_at)
                   VALUES (${`md_${kind}`}, 'p_1', ${kind}, 'x/y', 'x', 1, 'k', 1)`
        yield* add(kind, "", { _tag: "media", items: [{ _tag: "upload", mediaId: `md_${kind}` }] })
      }
    }).pipe(Effect.provide(db(url)))
    yield* migrate(url)
    yield* Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const links = yield* sql<{ id: string }>`SELECT id FROM messages WHERE has_link ORDER BY seq`
      expect(links.map((r) => r.id)).toEqual(["link", "both"])
      const kinds = yield* sql<{ id: string; media_kind: string }>`
        SELECT id, media_kind FROM messages WHERE media_kind IS NOT NULL ORDER BY seq`
      expect(kinds.map((r) => [r.id, r.media_kind])).toEqual([
        ["image", "photos"],
        ["video", "photos"],
        ["audio", "files"],
        ["voice", "voice"],
        ["file", "files"],
      ])
      expect(yield* sql`SELECT 1 FROM chat_requests`).toEqual([])
    }).pipe(Effect.provide(db(url)))
  }),
)
