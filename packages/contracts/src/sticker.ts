import { Effect, Schema } from "effect"
import { MediaId } from "./content.ts"
import { GroupId, Millis, PersonId } from "./ids.ts"

// Stickers (specs/stickers/SPEC.md). One kind of thing, used everywhere: sent big on its own, put inside text (where
// it replaces custom emoji), and as a reaction. People make packs in Settings or from any message; no Bot needed.
//
// In a message a sticker sits over its fallback emoji in the body (like a mention over `@handle`): older clients show
// the emoji. A message whose body is exactly one sticker shows it big (and its sound plays on tap).

/** `st_` + UUID v7. */
export const StickerId = Schema.String.check(Schema.isPattern(/^st_[0-9a-f-]{36}$/)).pipe(Schema.brand("StickerId"))
export type StickerId = typeof StickerId.Type

/** `sp_` + UUID v7. */
export const StickerPackId = Schema.String.check(Schema.isPattern(/^sp_[0-9a-f-]{36}$/)).pipe(
  Schema.brand("StickerPackId"),
)
export type StickerPackId = typeof StickerPackId.Type

/** Stickers in one pack. */
export const MAX_PACK_STICKERS = 120
/** Packs I made plus packs I added (Group packs don't count). */
export const MAX_PACKS = 50
/** Single stickers in "Saved stickers". */
export const MAX_SAVED_STICKERS = 200
/** Emoji a sticker matches, for suggestions; the first is its fallback in text. */
export const MAX_STICKER_TAGS = 3
/** A sound sticker's longest sound. */
export const MAX_STICKER_SOUND_MS = 5000
/** Stickers inside one message's text. */
export const MAX_MESSAGE_STICKERS = 50
/** The largest sticker file (image, GIF, video or Lottie JSON). */
export const MAX_STICKER_BYTES = 2 * 1024 * 1024
/** The largest sound file. */
export const MAX_STICKER_SOUND_BYTES = 512 * 1024
export const PACK_NAME_MAX = 64

/** What a sticker's file is, from its content type: picks how a client draws it. */
export const StickerFormat = Schema.Literals(["image", "video", "lottie"])
export type StickerFormat = typeof StickerFormat.Type

/** Content types a sticker file may have, and the format each draws as. GIF, APNG and WebP may move; still "image". */
export const STICKER_TYPES: Readonly<Record<string, StickerFormat>> = {
  "image/png": "image",
  "image/apng": "image",
  "image/gif": "image",
  "image/webp": "image",
  "image/jpeg": "image",
  "video/webm": "video",
  "video/mp4": "video",
  "application/json": "lottie",
}

/** Content types a sound may have. */
export const STICKER_SOUND_TYPES: ReadonlyArray<string> = [
  "audio/mpeg",
  "audio/mp4",
  "audio/aac",
  "audio/ogg",
  "audio/webm",
  "audio/wav",
  "audio/x-wav",
]

/** `:name:` in the composer: 2–32 of a–z, 0–9 and _. */
export const StickerName = Schema.String.check(Schema.isPattern(/^[a-z0-9_]{2,32}$/))

/**
 * One emoji as people see it, as a pattern (`u` flag): a flag, a flag of tags (🏴󠁧󠁢󠁥󠁮󠁧󠁿), a keycap (#️⃣), or pictures joined
 * by ZWJ, each with its "draw as emoji" mark and skin tone. Written out because `Intl.Segmenter` and the `v` flag are
 * not on every engine the apps run on.
 */
const EMOJI =
  "(?:[\\u{1F1E6}-\\u{1F1FF}]{2}" +
  "|\\u{1F3F4}[\\u{E0020}-\\u{E007E}]+\\u{E007F}" +
  "|[0-9#*]\\uFE0F?\\u20E3" +
  "|PIC(?:\\u200DPIC)*)".replaceAll("PIC", "\\p{Extended_Pictographic}\\uFE0F?[\\u{1F3FB}-\\u{1F3FF}]?")

/** The emoji in a text, in order, each whole: never the 👍 of a 👍🏽. */
export const emojiIn = (text: string): ReadonlyArray<{ readonly emoji: string; readonly start: number }> =>
  [...text.matchAll(new RegExp(EMOJI, "gu"))].map((m) => ({ emoji: m[0], start: m.index }))

/** Exactly one emoji. A tag is drawn over by its sticker, so it must never be able to hide a mention, a link or words. */
export const StickerEmoji = Schema.String.check(Schema.isMaxLength(16), Schema.isPattern(new RegExp(`^${EMOJI}$`, "u")))

export const StickerTags = Schema.Array(StickerEmoji).check(Schema.isMinLength(1), Schema.isMaxLength(MAX_STICKER_TAGS))

const Count = Schema.Finite.check(Schema.isInt(), Schema.isBetween({ minimum: 0, maximum: 2_147_483_647 }))

export const Sticker = Schema.Struct({
  id: StickerId,
  packId: StickerPackId,
  /** Served by `GET /api/media/:id` to anyone signed in to the server: stickers are made to be passed around. */
  mediaId: MediaId,
  format: StickerFormat,
  width: Schema.NullOr(Count),
  height: Schema.NullOr(Count),
  name: StickerName,
  /** 1–3 emoji; `tags[0]` is the fallback in a message body. */
  tags: StickerTags,
  /** A sound sticker's sound: plays when tapped while shown big, never in text or reactions. */
  soundMediaId: Schema.NullOr(MediaId),
  soundMs: Schema.NullOr(Count),
})
export type Sticker = typeof Sticker.Type

/** Whose pack: mine, someone else's, or a Group's (managed with ManageStickers). */
export const StickerPackOwner = Schema.Union([
  Schema.TaggedStruct("Person", { personId: PersonId, name: Schema.String }),
  Schema.TaggedStruct("Group", { groupId: GroupId, name: Schema.String }),
])
export type StickerPackOwner = typeof StickerPackOwner.Type

/** "private": only its owner (or Group) adds it; anyone can still save or copy a single sticker they see. "link": anyone can add it. */
export const StickerPackShare = Schema.Literals(["private", "link"])
export type StickerPackShare = typeof StickerPackShare.Type

export const StickerPackName = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(PACK_NAME_MAX),
  Schema.isPattern(/^\S(?:[^\p{Cc}]*\S)?$/u),
)

export const StickerPack = Schema.Struct({
  id: StickerPackId,
  name: StickerPackName,
  owner: StickerPackOwner,
  share: StickerPackShare,
  /** In the pack's order. */
  stickers: Schema.Array(Sticker),
  /** True when I may edit it: my own pack, or a Group pack where I have ManageStickers. */
  canEdit: Schema.Boolean,
  createdAt: Millis,
})
export type StickerPack = typeof StickerPack.Type

/** Everything in my Stickers tab, in its order. `stickers.changes` says when to ask for it again. */
export const StickerLibrary = Schema.Struct({
  /** Packs I made and packs I added, in my order (`stickers.reorderPacks`). */
  packs: Schema.Array(StickerPack),
  /** Packs of the Groups I'm in, by Group name. */
  groupPacks: Schema.Array(StickerPack),
  /** Single stickers I saved, newest first. */
  saved: Schema.Array(Sticker),
})
export type StickerLibrary = typeof StickerLibrary.Type

/** What `stickers.copy` answers: my library, and the copies it made (what an Undo removes). */
export const StickerCopies = Schema.Struct({ library: StickerLibrary, created: Schema.Array(StickerId) })
export type StickerCopies = typeof StickerCopies.Type

export const EMPTY_STICKER_LIBRARY: StickerLibrary = { packs: [], groupPacks: [], saved: [] }

/** Where a sticker sits in a body I send: [start, end) in UTF-16 units over `tags[0]` of that sticker. */
export const StickerSpan = Schema.Struct({
  stickerId: StickerId,
  start: Count,
  end: Count,
})
export type StickerSpan = typeof StickerSpan.Type

/** A sticker in a message, as clients read it: the span plus the sticker itself (so no lookup is needed). */
export const MessageSticker = Schema.Struct({
  sticker: Sticker,
  start: Count,
  end: Count,
})
export type MessageSticker = typeof MessageSticker.Type

/** Message.stickers: older servers send no key. */
export const MessageStickersField = Schema.Array(MessageSticker).pipe(Schema.withDecodingDefaultKey(Effect.succeed([])))

/** Reaction.sticker: a sticker reaction (its `emoji` is then the sticker's fallback). Older servers send no key. */
export const ReactionStickerField = Schema.NullOr(Sticker).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null)))

/** What a person edits on one sticker. */
export const StickerDraft = Schema.Struct({
  name: StickerName,
  tags: StickerTags,
  soundMediaId: Schema.NullOr(MediaId),
})
export type StickerDraft = typeof StickerDraft.Type

/** What a send or edit is refused with when a sticker's emoji changed since the client loaded it: load it and send again. */
export const STICKER_MOVED = "A sticker must sit over its own emoji"

/** True when the body is exactly one sticker: it shows big, and plays its sound on tap. */
export const isStickerOnly = (body: string, stickers: ReadonlyArray<{ start: number; end: number }>): boolean =>
  stickers.length === 1 && stickers[0]!.start === 0 && stickers[0]!.end === body.length

/**
 * The stickers an edit keeps when it doesn't say (an older client, which sends only the text): those whose emoji is
 * surely still there, moved along with the text around it. One that could as well be an emoji the person typed is
 * dropped: a lost sticker leaves its emoji, a wrong one puts a picture over someone's words.
 */
export const keepStickers = (
  before: { readonly body: string; readonly stickers: ReadonlyArray<StickerSpan> },
  body: string,
): ReadonlyArray<StickerSpan> => {
  const old = before.body
  if (before.stickers.length === 0) return []
  const shift = body.length - old.length
  const short = Math.min(old.length, body.length)
  let head = 0
  while (head < short && old[head] === body[head]) head += 1
  let tail = 0
  while (tail < short && old[old.length - 1 - tail] === body[body.length - 1 - tail]) tail += 1

  const was = emojiIn(old)
  const is = emojiIn(body)
  const at = new Set(is.map((e) => `${e.start} ${e.emoji}`))
  /** Where the span is now, or null when it is gone or can't be told. */
  const moved = (s: StickerSpan): number | null => {
    const emoji = old.slice(s.start, s.end)
    const here = was.filter((e) => e.emoji === emoji)
    const there = is.filter((e) => e.emoji === emoji)
    // As many as before, and each was this same sticker: whichever moved where, they are the same.
    const own = (start: number) => before.stickers.some((x) => x.start === start && x.stickerId === s.stickerId)
    if (here.length === there.length && here.every((e) => own(e.start)))
      return there[here.findIndex((e) => e.start === s.start)]?.start ?? null
    // Else only by the untouched text before or after the change, and only when the other end doesn't disagree. Text
    // was swapped for some that has this emoji: which of the two is the old one can't be told.
    const swapped = head + tail < old.length
    if (swapped && there.some((e) => e.start + emoji.length > head && e.start < body.length - tail)) return null
    const inHead = (start: number) => start + emoji.length <= head
    const inTail = (start: number, length: number) => start >= length - tail
    const fixed = inHead(s.start)
    const slid = inTail(s.start, old.length)
    if (shift === 0) return fixed || slid ? s.start : null
    if (fixed === slid) return null
    const now = fixed ? s.start : s.start + shift
    return (fixed ? inTail(now, body.length) : inHead(now)) ? null : now
  }
  const taken = new Set<number>()
  return before.stickers
    .flatMap((s) => {
      const start = moved(s)
      if (start === null || taken.has(start) || !at.has(`${start} ${old.slice(s.start, s.end)}`)) return []
      taken.add(start)
      return [{ stickerId: s.stickerId, start, end: start + s.end - s.start }]
    })
    .sort((a, b) => a.start - b.start) // two may have swapped places, and readers go through them in order
}
