import { Invalid, MAX_PHOTO_BYTES, type Photo, type PhotoContentType } from "@nawah/contracts"
import { cleanPhoto } from "@nawah/templates"
import { Buffer } from "node:buffer"
import { Context, Effect, Layer } from "effect"

/** Where an account's photo is in the PhotoStore. */
export const accountPhotoKey = (id: string) => `accounts/${id}`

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

/** The bytes of a photo to store, or why not: no bucket, wrong size, or bytes that aren't the announced type. */
export const photoBytes = (store: { readonly enabled: boolean }, photo: Photo, noBucket: string) =>
  Effect.gen(function* () {
    if (!store.enabled) return yield* new Invalid({ message: noBucket })
    const bytes = Buffer.from(photo.data, "base64")
    if (bytes.length === 0 || bytes.length > MAX_PHOTO_BYTES)
      return yield* new Invalid({ message: `A photo is at most ${MAX_PHOTO_BYTES / 1024} KB` })
    // The announced type must match the bytes: the client's word isn't enough.
    if (photoType(bytes) !== photo.contentType)
      return yield* new Invalid({ message: `The photo is not a ${photo.contentType} image` })
    // Without where and when it was taken. One this can't read is kept as it came, like an upload.
    return cleanPhoto(bytes, "look")?.bytes ?? bytes
  })

/** A stored photo as the client gets it, or null when there is none (or it isn't an image we accept). */
export const storedPhoto = (store: { get(key: string): Effect.Effect<Uint8Array | null> }, key: string) =>
  Effect.map(store.get(key), (bytes): Photo | null => {
    const contentType = bytes && photoType(bytes)
    return bytes && contentType ? { contentType, data: Buffer.from(bytes).toString("base64") } : null
  })
