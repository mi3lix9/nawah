import type { PhotoContentType } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"

/** The type a photo's first bytes announce, or null if they announce none we accept. */
export const photoType = (b: Uint8Array): PhotoContentType | null => {
  const at = (i: number, ...bytes: Array<number>) => bytes.every((x, k) => b[i + k] === x)
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg"
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png"
  // "RIFF" <size> "WEBP"
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp"
  return null
}

export interface S3Options {
  readonly endpoint: string
  readonly bucket: string
  readonly accessKeyId: string
  readonly secretAccessKey: string
  readonly region: string
}

/** Where Group photos live: an S3-compatible bucket, or nowhere when the server has none (`enabled: false`). */
export class PhotoStore extends Context.Service<
  PhotoStore,
  {
    readonly enabled: boolean
    put(key: string, bytes: Uint8Array): Effect.Effect<void>
    get(key: string): Effect.Effect<Uint8Array | null>
    remove(key: string): Effect.Effect<void>
  }
>()("@nawah/server/groups/PhotoStore") {
  static readonly layerNone = Layer.succeed(
    PhotoStore,
    PhotoStore.of({
      enabled: false,
      put: () => Effect.die("PhotoStore.put without a bucket"),
      get: () => Effect.succeed(null),
      remove: () => Effect.void,
    }),
  )

  /** For tests. */
  static readonly layerMemory = Layer.sync(PhotoStore, () => {
    const files = new Map<string, Uint8Array>()
    return PhotoStore.of({
      enabled: true,
      put: (key, bytes) => Effect.sync(() => void files.set(key, bytes)),
      get: (key) => Effect.sync(() => files.get(key) ?? null),
      remove: (key) => Effect.sync(() => void files.delete(key)),
    })
  })

  /** A failing bucket is a defect: the request fails, nothing half-written is reported as saved. */
  static layerS3 = (options: S3Options) =>
    Layer.sync(PhotoStore, () => {
      const s3 = new Bun.S3Client(options)
      return PhotoStore.of({
        enabled: true,
        put: (key, bytes) => Effect.promise(() => s3.write(key, bytes)).pipe(Effect.asVoid),
        get: (key) =>
          Effect.promise(async () => {
            const file = s3.file(key)
            return (await file.exists()) ? await file.bytes() : null
          }),
        remove: (key) => Effect.promise(() => s3.delete(key)),
      })
    })
}
