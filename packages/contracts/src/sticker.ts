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

/** One emoji (a grapheme, with skin tone or ZWJ parts). */
export const StickerEmoji = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(16))

export const StickerTags = Schema.Array(StickerEmoji).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(MAX_STICKER_TAGS),
)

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

/** Everything in my Stickers tab, in its order. `StickersChanged` keeps every app of mine in step. */
export const StickerLibrary = Schema.Struct({
  /** Packs I made and packs I added, in my order (`stickers.reorderPacks`). */
  packs: Schema.Array(StickerPack),
  /** Packs of the Groups I'm in, by Group name. */
  groupPacks: Schema.Array(StickerPack),
  /** Single stickers I saved, newest first. */
  saved: Schema.Array(Sticker),
})
export type StickerLibrary = typeof StickerLibrary.Type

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
export const MessageStickersField = Schema.Array(MessageSticker).pipe(
  Schema.withDecodingDefaultKey(Effect.succeed([])),
)

/** Reaction.sticker: a sticker reaction (its `emoji` is then the sticker's fallback). Older servers send no key. */
export const ReactionStickerField = Schema.NullOr(Sticker).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null)))

/** What a person edits on one sticker. */
export const StickerDraft = Schema.Struct({
  name: StickerName,
  tags: StickerTags,
  soundMediaId: Schema.NullOr(MediaId),
})
export type StickerDraft = typeof StickerDraft.Type

/** True when the body is exactly one sticker: it shows big, and plays its sound on tap. */
export const isStickerOnly = (body: string, stickers: ReadonlyArray<{ start: number; end: number }>): boolean =>
  stickers.length === 1 && stickers[0]!.start === 0 && stickers[0]!.end === body.length
