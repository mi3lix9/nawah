import {
  type BotTemplatePackage,
  decodeTemplateIndex,
  Invalid,
  MAX_TEMPLATE_TEXT,
  type TemplateIndex,
  type TemplateIndexEntry,
} from "@nawah/contracts"
import { verifyPackage } from "@nawah/templates"
import { Context, Effect, Layer } from "effect"
import { Singleton } from "effect/cluster"
import { SqlClient } from "effect/sql"
import { BotService } from "../bots/BotService.ts"
import { requestRemote } from "../media/proxy.ts"
import { Remote } from "../media/Remote.ts"
import { now } from "../util.ts"
import { blockOf, loadBlocklist, readSource } from "./source.ts"
import { TemplateSettings } from "./TemplateSettings.ts"

export const READ_GALLERY_EVERY_MS = 60 * 60_000
/** The job publishes at most 20 MB. */
const MAX_INDEX_BYTES = 24 * 1024 * 1024

export interface Gallery extends TemplateIndex {
  readonly readAt: number
  readonly byPlace: ReadonlyMap<string, TemplateIndexEntry>
}
const placeOf = (repository: string, path: string) => `${repository.toLowerCase()} ${path}`

/**
 * The public gallery (specs/bot-model/SPEC.md §4) as this server last read it. Reading it is `refresh`'s job, once an
 * hour in the background; everything else answers from the copy in the database, so no request waits for GitHub's list.
 */
export class TemplateGallery extends Context.Service<
  TemplateGallery,
  {
    /** `off`: the operator turned it off. `waiting`: it hasn't been read yet. */
    readonly state: Effect.Effect<Gallery | "off" | "waiting">
    readonly entry: (repository: string, path: string) => Effect.Effect<TemplateIndexEntry | null>
    /** An entry's package, checked against its digest. */
    readonly package: (entry: TemplateIndexEntry) => Effect.Effect<BotTemplatePackage, Invalid>
    /** Reads the index unless someone did within the hour. true: there is a new one. A bad answer changes nothing. */
    readonly refresh: Effect.Effect<boolean>
  }
>()("@nawah/server/templates/TemplateGallery") {
  static readonly layer = Layer.effect(
    TemplateGallery,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const remote = yield* Remote
      const { registryUrl } = yield* TemplateSettings
      /** What the database had at `readAt`, taken apart once. */
      let copy: Gallery | null = null

      // Another gallery's copy, or one from before it was turned off, says nothing here; nor does its blocklist.
      yield* sql`DELETE FROM template_gallery WHERE url IS DISTINCT FROM ${registryUrl}`.pipe(Effect.orDie)

      const decode = (text: string): TemplateIndex | null => {
        try {
          return decodeTemplateIndex(JSON.parse(text))?.index ?? null
        } catch {
          return null
        }
      }

      const state = Effect.gen(function* () {
        if (registryUrl === null) return "off" as const
        const [row] = yield* sql<{ readAt: number }>`
          SELECT read_at FROM template_gallery WHERE read_at IS NOT NULL AND url = ${registryUrl}`
        if (!row) return "waiting" as const
        if (copy?.readAt !== row.readAt) {
          const [stored] = yield* sql<{ indexText: string; readAt: number }>`
            SELECT index_text, read_at FROM template_gallery WHERE index_text IS NOT NULL`
          const index = stored ? decode(stored.indexText) : null
          if (!stored || index === null) return "waiting" as const
          copy = {
            ...index,
            readAt: stored.readAt,
            byPlace: new Map(index.templates.map((entry) => [placeOf(entry.repository, entry.path), entry])),
          }
        }
        return copy
      }).pipe(Effect.orDie)

      const entry = (repository: string, path: string) =>
        Effect.map(state, (gallery) =>
          typeof gallery === "string" ? null : (gallery.byPlace.get(placeOf(repository, path)) ?? null),
        )

      const fetch = (path: string, maxBytes: number, timeout: "10 seconds" | "60 seconds") =>
        requestRemote(`${registryUrl}/${path}`, {
          accept: "application/json",
          maxBytes,
          sameOrigin: true,
          timeout,
          headers: { "user-agent": "template-reader" },
        }).pipe(
          Effect.provideService(Remote, remote),
          Effect.filterOrFail(
            (res) => res.status === 200,
            (res) => new Invalid({ message: `The gallery answered ${res.status}` }),
          ),
          Effect.map((res) => new TextDecoder().decode(res.bytes)),
        )

      const getPackage = Effect.fn("TemplateGallery.package")(function* (wanted: TemplateIndexEntry) {
        const text = yield* fetch(`packages/${wanted.digest}.json`, MAX_TEMPLATE_TEXT, "10 seconds").pipe(
          Effect.mapError(() => new Invalid({ message: "The gallery can't be reached right now. Try again later." })),
        )
        // The raw JSON: a package from a newer publisher keeps its digest although keys of it are dropped here.
        const pkg = yield* Effect.try({
          try: () => verifyPackage(JSON.parse(text), wanted.digest),
          catch: () => null,
        }).pipe(Effect.orElseSucceed(() => null))
        if (pkg === null) return yield* new Invalid({ message: "The gallery's copy of this template is damaged" })
        return pkg
      })

      const refresh = Effect.fn("TemplateGallery.refresh")(function* () {
        if (registryUrl === null) return false
        const t = yield* now
        // Whoever moves the stamp reads it, for every instance.
        const [mine] = yield* sql`
          INSERT INTO template_gallery (url, tried_at) VALUES (${registryUrl}, ${t})
          ON CONFLICT (single) DO UPDATE SET tried_at = EXCLUDED.tried_at
            WHERE template_gallery.tried_at IS NULL OR template_gallery.tried_at <= ${t - READ_GALLERY_EVERY_MS}
          RETURNING single`
        if (!mine) return false
        const text = yield* fetch("index.json", MAX_INDEX_BYTES, "60 seconds").pipe(
          Effect.catch((e) => Effect.as(Effect.logWarning(`The public gallery can't be read: ${e.message}`), null)),
        )
        const index = text === null ? null : decode(text)
        if (index === null) {
          if (text !== null) yield* Effect.logWarning("The public gallery's index can't be read; the last copy stays")
          return false
        }
        yield* sql`
          UPDATE template_gallery SET index_text = ${text}, blocklist = ${JSON.stringify(index.blocklist)}::jsonb, read_at = ${t}
          WHERE url = ${registryUrl}`
        return true
      }, Effect.orDie)

      return TemplateGallery.of({ state, entry, package: getPackage, refresh: refresh() })
    }),
  )
}

/** Reads the gallery when it is due, and tells the owners of Bots whose template was taken down, or let back. */
export const galleryRound = Effect.fn("galleryRound")(function* () {
  const sql = yield* SqlClient.SqlClient
  const gallery = yield* TemplateGallery
  const bots = yield* BotService
  const before = yield* loadBlocklist(sql)
  if (!(yield* gallery.refresh)) return
  const after = yield* loadBlocklist(sql)
  if (JSON.stringify(before) === JSON.stringify(after)) return
  const made = yield* sql<{ id: string; source: string }>`
    SELECT id, template_source::text AS source FROM bots WHERE template_source IS NOT NULL`
  for (const { id, source } of made) {
    const from = readSource(source)
    if (blockOf(before, from) !== blockOf(after, from)) yield* bots.announce(id as never)
  }
}, Effect.orDie)

/** On whichever runner owns the singleton. It asks often and reads hourly: `refresh` keeps the time. */
export const TemplateGalleryReader = Singleton.make(
  "TemplateGalleryReader",
  galleryRound().pipe(
    Effect.catchCause((cause) => Effect.logError("reading the public gallery failed", cause)),
    Effect.andThen(Effect.sleep("5 minutes")),
    Effect.forever,
  ),
)
