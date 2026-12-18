// Phone-only helpers of the attach sheet and the voice recorder.
import { isAlbumImage } from "@nawah/client"

/** Gallery takes photos the server stores as images, and video; the rest (heic, svg…) is sent from File. */
export const isAlbumPick = (p: { readonly mime: string }) => isAlbumImage(p.mime) || p.mime.startsWith("video/")

/** A recorder's metering level (dB, 0 = loudest) as 0–1 over the last 60 dB. */
export const voiceLevel = (db: number | undefined) =>
  db === undefined ? 0 : Math.round(Math.min(1, Math.max(0, (db + 60) / 60)) * 100) / 100

const MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  "3gp": "video/3gpp",
  m4a: "audio/mp4",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  wav: "audio/wav",
  aac: "audio/aac",
  pdf: "application/pdf",
  zip: "application/zip",
  txt: "text/plain",
}

/** A file's type from its extension, else what the gallery says it is (photo → jpeg, video → mp4). */
export const mimeOf = (name: string, mediaType: "photo" | "video" | "audio" | "unknown"): string =>
  MIME[/\.([A-Za-z0-9]+)$/.exec(name)?.[1]?.toLowerCase() ?? ""] ??
  { photo: "image/jpeg", video: "video/mp4", audio: "audio/mp4", unknown: "application/octet-stream" }[mediaType]
