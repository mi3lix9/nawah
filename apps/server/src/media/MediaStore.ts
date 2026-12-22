import { Context, Effect, Layer } from "effect"
import { rm } from "node:fs/promises"
import { join } from "node:path"
import type { S3Options } from "../groups/PhotoStore.ts"

/** A stored file: its size, and a lazy slice of it (`end` exclusive) that streams when it is read. */
export interface StoredFile {
  readonly size: number
  slice(start: number, end: number): Blob
}

/**
 * Where uploaded media live, by key (a media id): the S3 bucket under `media/`, a local directory, or memory (tests).
 * A failing bucket or disk is a defect: the request fails, nothing half-written is reported as saved.
 */
export class MediaStore extends Context.Service<
  MediaStore,
  {
    put(key: string, bytes: Uint8Array): Effect.Effect<void>
    open(key: string): Effect.Effect<StoredFile | null>
    /** A file that isn't there counts as deleted. */
    delete(key: string): Effect.Effect<void>
  }
>()("@nawah/server/media/MediaStore") {
  static readonly layerMemory = Layer.sync(MediaStore, () => {
    const files = new Map<string, Uint8Array>()
    return MediaStore.of({
      put: (key, bytes) => Effect.sync(() => void files.set(key, bytes)),
      open: (key) =>
        Effect.sync(() => {
          const bytes = files.get(key)
          return bytes
            ? { size: bytes.length, slice: (a, b) => new Blob([bytes as Uint8Array<ArrayBuffer>]).slice(a, b) }
            : null
        }),
      delete: (key) => Effect.sync(() => void files.delete(key)),
    })
  })

  /** Keys are server-made media ids, so they never climb out of `dir`. */
  static layerLocal = (dir: string) =>
    Layer.succeed(
      MediaStore,
      MediaStore.of({
        put: (key, bytes) => Effect.promise(() => Bun.write(join(dir, key), bytes)).pipe(Effect.asVoid),
        open: (key) =>
          Effect.promise(async () => {
            const file = Bun.file(join(dir, key))
            return (await file.exists()) ? { size: file.size, slice: (a: number, b: number) => file.slice(a, b) } : null
          }),
        delete: (key) => Effect.promise(() => rm(join(dir, key), { force: true })),
      }),
    )

  static layerS3 = (options: S3Options) =>
    Layer.sync(MediaStore, () => {
      const s3 = new Bun.S3Client(options)
      return MediaStore.of({
        put: (key, bytes) => Effect.promise(() => s3.write(`media/${key}`, bytes)).pipe(Effect.asVoid),
        open: (key) =>
          Effect.promise(async () => {
            const file = s3.file(`media/${key}`)
            if (!(await file.exists())) return null
            return { size: (await file.stat()).size, slice: (a: number, b: number) => file.slice(a, b) }
          }),
        delete: (key) => Effect.promise(() => s3.delete(`media/${key}`)),
      })
    })
}
