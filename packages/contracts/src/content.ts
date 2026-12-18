import { Schema } from "effect"
import { MemberId, Millis } from "./ids.ts"

/**
 * What a message carries besides its text (Telegram's media, location, contact, poll and checklist,). `body` stays the caption; a message with content may have an empty body. Spec: specs/rich-messages/SPEC.md.
 */

const text = (max: number) => Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max))
/** At most a Postgres `integer`: a bigger number would be a 500 when stored. */
const Count = Schema.Finite.check(Schema.isInt(), Schema.isBetween({ minimum: 0, maximum: 2_147_483_647 }))
/** An id the sender picks for an option, item, button or field: unique inside its message. */
export const LocalId = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,64}$/))
export type LocalId = typeof LocalId.Type

// ── media ───────────────────────────────────────────────────────────────────────────────────────

/** `md_` + UUID v7. Served by `GET /api/media/:id?ticket=` to its uploader and to members who can see a message with it. */
export const MediaId = Schema.String.check(Schema.isPattern(/^md_[0-9a-f-]{36}$/)).pipe(Schema.brand("MediaId"))
export type MediaId = typeof MediaId.Type

/** "voice" is a recording made in the composer (shown with a waveform); "audio" a music or sound file. */
export const MediaKind = Schema.Literals(["image", "video", "audio", "voice", "file"])
export type MediaKind = typeof MediaKind.Type

/** 100 MB: the largest upload (`POST /api/media`). */
export const MAX_MEDIA_BYTES = 100 * 1024 * 1024
/** The most items in one album or file group (Telegram: 10). */
export const MAX_ALBUM = 10
/** Bars in a voice waveform, each 0–31. */
export const WAVEFORM_BARS = 64

/** An uploaded file, as `POST /api/media` answers it and messages carry it. */
export const Media = Schema.Struct({
  id: MediaId,
  kind: MediaKind,
  contentType: Schema.String,
  /** The file's name as uploaded, for files and audio. */
  name: Schema.String,
  size: Count,
  width: Schema.NullOr(Count),
  height: Schema.NullOr(Count),
  durationMs: Schema.NullOr(Count),
  /** Voice only: WAVEFORM_BARS levels, 0–31. */
  waveform: Schema.NullOr(Schema.Array(Count)),
})
export type Media = typeof Media.Type

/** What a client tells the server about a file it uploads (`X-Nawah-Media` header, JSON). The server checks the bytes. */
export const MediaUpload = Schema.Struct({
  name: Schema.String.check(Schema.isMaxLength(255)),
  /** Absent: the server picks image, video, audio or file from the type. Only "voice" needs saying. */
  kind: Schema.optionalKey(MediaKind),
  width: Schema.optionalKey(Count),
  height: Schema.optionalKey(Count),
  durationMs: Schema.optionalKey(Count),
  waveform: Schema.optionalKey(Schema.Array(Count).check(Schema.isMaxLength(WAVEFORM_BARS))),
})
export type MediaUpload = typeof MediaUpload.Type

/** `media.ticket`: appended to media URLs (`?ticket=`), since an <img> or <video> can't send a bearer token. */
export const MediaTicket = Schema.Struct({ ticket: Schema.String, expiresAt: Millis })
export type MediaTicket = typeof MediaTicket.Type

/** An item of a media message as a sender gives it: an uploaded file, or an https URL the server fetches and keeps. */
export const MediaRef = Schema.Union([
  Schema.TaggedStruct("upload", { mediaId: MediaId }),
  /** Images only, ≤ 10 MB; fetched once by the server (no private addresses), so viewers never load the URL. */
  Schema.TaggedStruct("url", { url: Schema.String.check(Schema.isPattern(/^https:\/\//), Schema.isMaxLength(2000)) }),
])
export type MediaRef = typeof MediaRef.Type

// ── location and contact ────────────────────────────────────────────────────────────────────────

export const Location = Schema.Struct({
  latitude: Schema.Finite.check(Schema.isBetween({ minimum: -90, maximum: 90 })),
  longitude: Schema.Finite.check(Schema.isBetween({ minimum: -180, maximum: 180 })),
  /** A place's name ("Cafe Nawah"); null for a plain point. */
  title: Schema.NullOr(text(120)),
  address: Schema.NullOr(text(200)),
})
export type Location = typeof Location.Type

/** A shared contact card. At least one of phone, email or memberId. */
export const Contact = Schema.Struct({
  name: text(120),
  phone: Schema.NullOr(text(40)),
  email: Schema.NullOr(text(200)),
  /** A member of this server: tapping the card opens their profile. */
  memberId: Schema.NullOr(MemberId),
})
export type Contact = typeof Contact.Type

// ── poll and to-do list ─────────────────────────────────────────────────────────────────────────

export const MAX_POLL_OPTIONS = 12
export const MAX_TODO_ITEMS = 30

export const PollOption = Schema.Struct({ id: LocalId, text: text(100) })
export type PollOption = typeof PollOption.Type

export const NewPoll = Schema.Struct({
  question: text(300),
  options: Schema.Array(PollOption).check(Schema.isMinLength(2), Schema.isMaxLength(MAX_POLL_OPTIONS)),
  multiple: Schema.Boolean,
  /** True: counts only; nobody sees who voted for what. */
  anonymous: Schema.Boolean,
})
export type NewPoll = typeof NewPoll.Type

export const PollTally = Schema.Struct({
  optionId: LocalId,
  count: Count,
  /** Who voted for it; always empty in an anonymous poll. */
  memberIds: Schema.Array(MemberId),
})
export type PollTally = typeof PollTally.Type

export const TodoListItem = Schema.Struct({ id: LocalId, text: text(200) })
export type TodoListItem = typeof TodoListItem.Type

export const NewTodo = Schema.Struct({
  title: text(200),
  items: Schema.Array(TodoListItem).check(Schema.isMinLength(1), Schema.isMaxLength(MAX_TODO_ITEMS)),
  /** False: only the author marks items done. */
  othersCanMark: Schema.Boolean,
})
export type NewTodo = typeof NewTodo.Type

export const TodoMark = Schema.Struct({ itemId: LocalId, by: MemberId, at: Millis })
export type TodoMark = typeof TodoMark.Type

// ── the union ───────────────────────────────────────────────────────────────────────────────────

/** What `messages.send` takes in `content`. */
export const NewContent = Schema.Union([
  Schema.TaggedStruct("media", {
    items: Schema.Array(MediaRef).check(Schema.isMinLength(1), Schema.isMaxLength(MAX_ALBUM)),
  }),
  Schema.TaggedStruct("location", { location: Location }),
  Schema.TaggedStruct("contact", { contact: Contact }),
  Schema.TaggedStruct("poll", { poll: NewPoll }),
  Schema.TaggedStruct("todo", { todo: NewTodo }),
])
export type NewContent = typeof NewContent.Type

/** What a message carries, as each reader gets it (votes and marks included). */
export const Content = Schema.Union([
  Schema.TaggedStruct("media", { items: Schema.Array(Media) }),
  Schema.TaggedStruct("location", { location: Location }),
  Schema.TaggedStruct("contact", { contact: Contact }),
  Schema.TaggedStruct("poll", {
    poll: NewPoll,
    tallies: Schema.Array(PollTally),
    /** People who voted (each counted once). */
    voters: Count,
    /** The reader's own votes. */
    mine: Schema.Array(LocalId),
    closed: Schema.Boolean,
  }),
  Schema.TaggedStruct("todo", { todo: NewTodo, done: Schema.Array(TodoMark) }),
])
export type Content = typeof Content.Type

// ── text ─────────────────────────────────────────────────────────────────────────────────────────

/** `0:12`, `3:05`, `1:02:03`. */
export const formatDuration = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const mm = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, "0")
  return h > 0 ? `${h}:${String(mm).padStart(2, "0")}:${ss}` : `${mm}:${ss}`
}

const plural = (n: number, one: string) => (n === 1 ? one : `${one}s`)

const summaryOf = (c: Content): string => {
  switch (c._tag) {
    case "media": {
      const items = c.items
      const first = items[0]
      if (!first) return "📎 File"
      const n = items.length
      if (n === 1) {
        switch (first.kind) {
          case "image":
            return "📷 Photo"
          case "video":
            return "🎬 Video"
          case "voice":
            return `🎤 Voice message${first.durationMs === null ? "" : ` (${formatDuration(first.durationMs)})`}`
          case "audio":
            return `🎵 ${first.name}`
          case "file":
            return `📎 ${first.name}`
        }
      }
      if (items.every((i) => i.kind === "image")) return `📷 ${n} photos`
      if (items.every((i) => i.kind === "video")) return `🎬 ${n} videos`
      if (items.every((i) => i.kind === "file")) return `📎 ${n} ${plural(n, "file")}`
      if (items.every((i) => i.kind === "audio")) return `🎵 ${n} audio files`
      return `📷 ${n} items`
    }
    case "location":
      return "📍 Location"
    case "contact":
      return `👤 ${c.contact.name}`
    case "poll":
      return `📊 ${c.poll.question}`
    case "todo":
      return `☑️ ${c.todo.title}`
  }
}

/** One line for a content message (Home row, reply excerpt): the summary, then the caption when there is one. */
export const contentSummary = (content: Content, body: string): string => {
  const s = summaryOf(content)
  return body === "" ? s : `${s} ${body}`
}
