// What the sticker editor starts from: a photo, GIF or video of a message, or a file picked on this device.
import type { Media, Message } from "@nawah/contracts"
import type { Picked } from "../conversation/attach/picked.ts"

export interface StickerSource {
  readonly key: string
  readonly name: string
  readonly type: string
  readonly video: boolean
  /** Where it is: an upload of a message, or a file here. */
  readonly from: { readonly _tag: "media"; readonly id: Media["id"] } | { readonly _tag: "file"; readonly uri: string }
}

/** The longest video "Add to stickers" takes; the editor then keeps up to 3 s of it. */
export const MAX_SOURCE_MS = 60_000
/** A sticker's longest video. */
export const MAX_CLIP_MS = 3000

/** The photos, GIFs and short videos of a message, that can become a sticker. */
export const sourcesOf = (m: Message): ReadonlyArray<StickerSource> =>
  m.deletedAt === null && m.content?._tag === "media"
    ? m.content.items
        .filter((x) => x.kind === "image" || (x.kind === "video" && (x.durationMs ?? 0) <= MAX_SOURCE_MS))
        .map((x) => ({
          key: x.id,
          name: x.name,
          type: x.contentType,
          video: x.kind === "video",
          from: { _tag: "media", id: x.id },
        }))
    : []

export const pickedSource = (p: Picked): StickerSource => ({
  key: p.key,
  name: p.name,
  type: p.type,
  video: p.kind === "video" || p.type.startsWith("video/"),
  from: { _tag: "file", uri: p.uri },
})
