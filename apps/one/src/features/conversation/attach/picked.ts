// A file picked to send (gallery, camera, file or audio picker, drop, paste, voice recording), before it is uploaded.
import type { MediaKind } from "@nawah/contracts"

export interface Picked {
  /** Unique among the picks (attachReduce's key). */
  readonly key: string
  /** What <img>, <audio> and fetch read: file:// (native), blob: or data: (web). */
  readonly uri: string
  readonly name: string
  readonly type: string
  readonly size: number
  readonly kind: MediaKind
  readonly width?: number
  readonly height?: number
  readonly durationMs?: number
  readonly waveform?: ReadonlyArray<number>
}

/** Gallery's: a photo the server stores as an image (`kindOfType`), or a video. */
export const isAlbumPick = (p: Picked) => p.kind === "image" || p.kind === "video"

/** Photos and videos mix; files go with files and audio with audio. Anything else in one message is refused by the server. */
export const mixesKinds = (files: ReadonlyArray<Picked>) =>
  new Set(files.map((f) => (isAlbumPick(f) ? "visual" : f.kind))).size > 1

/** `blob` as the upload body: a file:// fetch can come back with no type, which the server would store as a plain file. */
export const typedBlob = (blob: Blob, type: string) => (blob.type ? blob : new Blob([blob], { type }))
