// What the attach sheet's forms send, and the files they upload: one copy for web, One and phone.
import type { Contact, MediaKind, MediaUpload, NewContent, NewPoll, NewTodo } from "@nawah/contracts"
import { contentSummary } from "@nawah/contracts"

/** One editable line of a poll or to-do list; `id` becomes the option's or item's LocalId. */
export interface Row {
  readonly id: string
  readonly text: string
}

let nextRow = 0
/** A fresh row id, unique for this run (`[A-Za-z0-9_-]`, as LocalId wants). */
export const rowId = () => `r${Date.now().toString(36)}${(nextRow++).toString(36)}`

export const addRow = (rows: ReadonlyArray<Row>, max: number): ReadonlyArray<Row> =>
  rows.length >= max ? rows : [...rows, { id: rowId(), text: "" }]

export const removeRow = (rows: ReadonlyArray<Row>, id: string, min: number): ReadonlyArray<Row> =>
  rows.length <= min ? rows : rows.filter((r) => r.id !== id)

/** The rows with words, trimmed; null when one is longer than `max` or two say the same. */
const filled = (rows: ReadonlyArray<Row>, max: number) => {
  const out = rows.map((r) => ({ id: r.id, text: r.text.trim() })).filter((r) => r.text !== "")
  if (out.some((r) => r.text.length > max)) return null
  const seen = new Set(out.map((r) => r.text.toLowerCase()))
  return seen.size === out.length ? out : null
}

export interface PollDraft {
  readonly question: string
  readonly options: ReadonlyArray<Row>
  readonly multiple: boolean
  readonly anonymous: boolean
}

/** The poll to send, or null until it has a question and two options. */
export const pollOf = (d: PollDraft): NewPoll | null => {
  const question = d.question.trim()
  const options = filled(d.options, 100)
  if (question === "" || question.length > 300 || !options || options.length < 2) return null
  return { question, options, multiple: d.multiple, anonymous: d.anonymous }
}

export interface TodoDraft {
  readonly title: string
  readonly items: ReadonlyArray<Row>
  readonly othersCanMark: boolean
}

/** The to-do list to send, or null until it has a title and an item. */
export const todoOf = (d: TodoDraft): NewTodo | null => {
  const title = d.title.trim()
  const items = filled(d.items, 200)
  if (title === "" || title.length > 200 || !items || items.length < 1) return null
  return { title, items, othersCanMark: d.othersCanMark }
}

const NUM = String.raw`(-?\d{1,3}(?:\.\d+)?)`
const PATTERNS = [
  new RegExp(String.raw`^\s*${NUM}\s*[,\s]\s*${NUM}\s*$`), // "24.71, 46.67"
  new RegExp(String.raw`@${NUM},${NUM}`), // Google: /@lat,lng,zoom
  new RegExp(String.raw`[?&](?:q|ll|query|center)=${NUM},${NUM}`), // Google ?q=, Apple ?ll=
  new RegExp(String.raw`mlat=${NUM}&mlon=${NUM}`), // OpenStreetMap
  new RegExp(String.raw`^geo:${NUM},${NUM}`), // geo: URI
]

/** Coordinates from "lat, lng" or a pasted maps link (Google, Apple, OpenStreetMap, geo:); null when none or out of range. */
export const parseCoords = (input: string): { latitude: number; longitude: number } | null => {
  // Arabic-Indic digits (٠–٩) and the Arabic decimal separator (٫) as a keyboard types them.
  const text = input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replaceAll("٫", ".")
    .trim()
  for (const p of PATTERNS) {
    const m = p.exec(text)
    if (!m) continue
    const latitude = Number(m[1])
    const longitude = Number(m[2])
    if (Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) return { latitude, longitude }
    return null
  }
  return null
}

/** A typed contact: one field takes an email (has "@") or a phone (digits). */
export const contactOf = (name: string, reach: string): Contact | null => {
  const n = name.trim()
  const r = reach.trim()
  if (n === "" || n.length > 120) return null
  if (r.includes("@")) return r.length <= 200 ? { name: n, phone: null, email: r, memberId: null } : null
  if (/^\+?[\d\s()-]{3,40}$/.test(r) && /\d{3}/.test(r.replace(/\D/g, "")))
    return { name: n, phone: r, email: null, memberId: null }
  return null
}

/** The only image types the server stores as images (it sniffs them); any other `image/*` is kept as a file. */
export const ALBUM_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const

export const isAlbumImage = (type: string) => (ALBUM_IMAGE_TYPES as ReadonlyArray<string>).includes(type)

/** A file's kind from its type: image (album types only), video or audio, else `fallback`; other images are files. */
export const kindOfType = (type: string, fallback: Exclude<MediaKind, "voice"> = "file"): Exclude<MediaKind, "voice"> =>
  type.startsWith("image/")
    ? isAlbumImage(type)
      ? "image"
      : "file"
    : type.startsWith("video/")
      ? "video"
      : type.startsWith("audio/")
        ? "audio"
        : fallback

/** What the picker knows about a file, as the upload's `X-Nawah-Media` header. */
export const uploadMetaOf = (a: {
  readonly name: string
  readonly width?: number | null
  readonly height?: number | null
  readonly durationMs?: number | null
  readonly kind?: MediaKind | undefined
  readonly waveform?: ReadonlyArray<number>
}): MediaUpload => {
  const ext = /\.[A-Za-z0-9]{1,8}$/.exec(a.name)?.[0] ?? ""
  const name = a.name.length <= 255 ? a.name : a.name.slice(0, 255 - ext.length) + ext
  const size = (x: number | null | undefined) => (x && x > 0 ? Math.round(x) : undefined)
  const width = size(a.width)
  const height = size(a.height)
  const durationMs = size(a.durationMs)
  return {
    name,
    ...(a.kind && { kind: a.kind }),
    ...(width && height && { width, height }),
    ...(durationMs && { durationMs }),
    ...(a.waveform && { waveform: [...a.waveform] }),
  }
}

/** The one-line summary of a message still on its way (as `contentSummary` says it once it arrives), or null for plain text. */
export const pendingSummary = (p: {
  readonly content?: NewContent | null
  readonly uploads?: ReadonlyArray<{ readonly type: string; readonly size: number; readonly meta: MediaUpload }>
}): string | null => {
  if (p.uploads && p.uploads.length > 0)
    return contentSummary(
      {
        _tag: "media",
        items: p.uploads.map((u) => ({
          id: "md_pending" as never,
          kind: u.meta.kind ?? kindOfType(u.type),
          contentType: u.type,
          name: u.meta.name,
          size: u.size,
          width: null,
          height: null,
          durationMs: u.meta.durationMs ?? null,
          waveform: null,
        })),
      },
      "",
    )
  const c = p.content
  if (!c) return null
  return contentSummary(
    c._tag === "poll"
      ? { ...c, tallies: [], voters: 0, mine: [], closed: false }
      : c._tag === "todo"
        ? { ...c, done: [] }
        : c._tag === "media"
          ? { _tag: "media", items: [] }
          : c,
    "",
  )
}
