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

/** `blob` as the upload body: a file:// fetch can come back with no type, which the server would store as a plain file. */
export const typedBlob = (blob: Blob, type: string) => (blob.type ? blob : new Blob([blob], { type }))
