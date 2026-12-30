import {
  AgainstRules,
  filterEntry,
  type FilterWord,
  Forbidden,
  Invalid,
  known,
  makeWordFilter,
  MAX_FILTER_WORDS,
  type PersonId,
} from "@nawah/contracts"
import { Context, Effect, Layer, Ref } from "effect"
import { SqlClient } from "effect/sql"
import { newId, now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { BANNED_WORDS } from "./bannedWords.ts"

type Texts = ReadonlyArray<string | null | undefined>

/**
 * The words and links no public place takes (specs/safety/FILTER-AND-BLOCK.md §1): Nawah's own list and the server owner's.
 * Whoever saves text that anyone may read asks `check` first; what people say in Chats and Rooms never comes here.
 */
export class WordFilter extends Context.Service<
  WordFilter,
  {
    /** Refuses when one of the texts has a banned word or link; nobody is told which. */
    check(texts: Texts): Effect.Effect<void, AgainstRules>
    breaks(texts: Texts): Effect.Effect<boolean>
    /** The owner's own, newest first. The three below are Forbidden for anyone but the server's owner. */
    list(me: PersonId): Effect.Effect<Array<FilterWord>, Forbidden>
    /** Idempotent: a word that is there already, however it is written, answers that one. */
    add(me: PersonId, text: string): Effect.Effect<FilterWord, Forbidden | Invalid>
    remove(me: PersonId, id: string): Effect.Effect<void, Forbidden>
  }
>()("@nawah/server/safety/WordFilter") {
  static readonly layer = Layer.effect(
    WordFilter,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace

      const load = sql<{ text: string }>`SELECT text FROM filter_words`.pipe(
        Effect.map((rows) => makeWordFilter([...BANNED_WORDS, ...rows.map((r) => r.text)])),
        Effect.orDie,
      )
      const refuses = yield* Ref.make(yield* load)
      const reload = Effect.flatMap(load, (next) => Ref.set(refuses, next))

      const breaks = Effect.fn("WordFilter.breaks")(function* (texts: Texts) {
        const refused = yield* Ref.get(refuses)
        return texts.some((text) => !!text && refused(text))
      })

      const check = Effect.fn("WordFilter.check")(function* (texts: Texts) {
        if (yield* breaks(texts)) return yield* new AgainstRules()
      })

      const requireOwner = Effect.fnUntraced(function* (me: PersonId) {
        if ((yield* workspace.ownerId) !== me) return yield* new Forbidden(known("filter-owner-only"))
      })

      const list = Effect.fn("WordFilter.list")(function* (me: PersonId) {
        yield* requireOwner(me)
        return [
          ...(yield* sql<FilterWord>`
            SELECT id, text, link, added_at FROM filter_words ORDER BY added_at DESC, id DESC`.pipe(Effect.orDie)),
        ]
      })

      const add = Effect.fn("WordFilter.add")(function* (me: PersonId, raw: string) {
        yield* requireOwner(me)
        const text = raw.trim()
        const entry = filterEntry(text)
        if (entry === null) return yield* new Invalid(known("filter-too-short"))
        const there = sql<FilterWord>`SELECT id, text, link, added_at FROM filter_words WHERE key = ${entry.key}`
        const [had] = yield* there.pipe(Effect.orDie)
        if (had) return had
        const [count] = yield* sql<{ n: number }>`SELECT count(*)::int AS n FROM filter_words`.pipe(Effect.orDie)
        if ((count?.n ?? 0) >= MAX_FILTER_WORDS) return yield* new Invalid(known("filter-full"))
        yield* sql`
          INSERT INTO filter_words (id, key, text, link, added_at)
          VALUES (${newId("fw")}, ${entry.key}, ${text}, ${entry.link}, ${yield* now})
          ON CONFLICT (key) DO NOTHING`.pipe(Effect.orDie)
        yield* reload
        return (yield* there.pipe(Effect.orDie))[0]!
      })

      const remove = Effect.fn("WordFilter.remove")(function* (me: PersonId, id: string) {
        yield* requireOwner(me)
        yield* sql`DELETE FROM filter_words WHERE id = ${id}`.pipe(Effect.orDie)
        yield* reload
      })

      return WordFilter.of({ check, breaks, list, add, remove })
    }),
  )
}
