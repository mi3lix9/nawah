// Stickers (specs/stickers/SPEC.md) for any platform: `:name:` in a draft to fallback emoji + spans and back,
// suggestions, search, and what a library holds. Pure, no DOM.
import {
  EMPTY_STICKER_LIBRARY,
  emojiIn,
  isStickerOnly,
  MAX_MESSAGE_STICKERS,
  type Message,
  type MessageSticker,
  type Reaction,
  type Sticker,
  StickerEmoji,
  type StickerLibrary,
  type StickerPack,
  type StickerSpan,
} from "@nawah/contracts"
import { Schema } from "effect"
import { highlightMarkdown } from "./markdown.ts"
import type { Store } from "./store.ts"

/** My Stickers tab; empty until loaded, and on a server from before stickers. */
export const stickerLibrary = (store: Store): StickerLibrary => store.stickers ?? EMPTY_STICKER_LIBRARY

export const withStickers = (store: Store, library: StickerLibrary): Store => ({ ...store, stickers: library })

/** Every pack of the library: mine and added in my order, then my Groups'. */
export const allPacks = (lib: StickerLibrary): ReadonlyArray<StickerPack> => [...lib.packs, ...lib.groupPacks]

const uniqueById = (list: ReadonlyArray<Sticker>): ReadonlyArray<Sticker> => [
  ...new Map(list.map((s) => [s.id as string, s])).values(),
]

/** Every sticker I can send, once each: my packs, my Groups' packs, then saved ones. */
export const libraryStickers = (lib: StickerLibrary): ReadonlyArray<Sticker> =>
  uniqueById([...allPacks(lib).flatMap((p) => p.stickers), ...lib.saved])

export const packOf = (lib: StickerLibrary, packId: string): StickerPack | undefined =>
  allPacks(lib).find((p) => p.id === packId)

/** Packs a sticker can be copied into: mine, and Group packs I manage. */
export const editablePacks = (lib: StickerLibrary): ReadonlyArray<StickerPack> => allPacks(lib).filter((p) => p.canEdit)

/** Whether the pack is one I added (so I can remove it), not one I own or a Group's. */
export const isAddedPack = (lib: StickerLibrary, packId: string) => lib.packs.some((p) => p.id === packId && !p.canEdit)

export const isSavedSticker = (lib: StickerLibrary, stickerId: string) => lib.saved.some((s) => s.id === stickerId)

/** Copies the sticker is already in: a copy keeps its file, so the same file in the pack means "already there". */
export const packHasSticker = (pack: StickerPack, sticker: Sticker) =>
  pack.stickers.some((s) => s.id === sticker.id || s.mediaId === sticker.mediaId)

/** Swaps one pack in the library (an edit's answer), or adds it: a Group's by Group name, mine at the end. */
export const upsertPack = (lib: StickerLibrary, pack: StickerPack): StickerLibrary => {
  const put = (list: ReadonlyArray<StickerPack>) =>
    list.some((p) => p.id === pack.id) ? list.map((p) => (p.id === pack.id ? pack : p)) : [...list, pack]
  return pack.owner._tag === "Group"
    ? { ...lib, groupPacks: put(lib.groupPacks).toSorted((a, b) => a.owner.name.localeCompare(b.owner.name)) }
    : { ...lib, packs: put(lib.packs) }
}

export const dropPack = (lib: StickerLibrary, packId: string): StickerLibrary => ({
  ...lib,
  packs: lib.packs.filter((p) => p.id !== packId),
  groupPacks: lib.groupPacks.filter((p) => p.id !== packId),
})

export const reorderPacks = (lib: StickerLibrary, ids: ReadonlyArray<string>): StickerLibrary => ({
  ...lib,
  packs: ids.flatMap((id) => lib.packs.find((p) => p.id === id) ?? []),
})

/** A sticker added to or changed in its pack. */
export const upsertSticker = (lib: StickerLibrary, sticker: Sticker): StickerLibrary => {
  const pack = packOf(lib, sticker.packId)
  if (!pack) return lib
  const stickers = pack.stickers.some((s) => s.id === sticker.id)
    ? pack.stickers.map((s) => (s.id === sticker.id ? sticker : s))
    : [...pack.stickers, sticker]
  return upsertPack(lib, { ...pack, stickers })
}

export const dropSticker = (lib: StickerLibrary, stickerId: string): StickerLibrary => {
  const without = (p: StickerPack) => ({ ...p, stickers: p.stickers.filter((s) => s.id !== stickerId) })
  return { ...lib, packs: lib.packs.map(without), groupPacks: lib.groupPacks.map(without) }
}

/**
 * Keeps something loaded up to date: each `ask` loads it again, one load at a time, so an older answer never lands on a
 * newer one. Asks while one is under way make one more load after it, and so does a local change (`current` moved): the
 * answer may be from before it.
 */
export const refresher = <A>(o: {
  readonly load: () => Promise<A>
  readonly current: () => unknown
  readonly apply: (a: A) => void
}): (() => void) => {
  let running = false
  let again = false
  const ask = () => {
    if (running) {
      again = true
      return
    }
    running = true
    const before = o.current()
    o.load()
      .then(
        (a) => {
          if (o.current() === before) o.apply(a)
          else again = true
        },
        // Offline, say: a reconnect loads everything.
        () => {},
      )
      .then(() => {
        running = false
        if (!again) return
        again = false
        ask()
      })
  }
  return ask
}

// ---- `:name:` in a draft ----------------------------------------------------------------------

/**
 * What the names in one draft stand for: the stickers picked there, or already in the message being edited, by token
 * name. They win over the library, so a sticker from outside it (or one of two with the same name) stays itself.
 */
export type StickerPicks = Readonly<Record<string, Sticker>>

const NAME = /[a-z0-9_]{2,32}/y

/** The first sticker of each name: the picked ones (as my library has them now), then my packs', my Groups', saved. */
const byName = (picks: StickerPicks, lib: StickerLibrary): ReadonlyMap<string, Sticker> => {
  const mine = new Map(libraryStickers(lib).map((s) => [s.id as string, s]))
  const out = new Map(Object.entries(picks).map(([name, s]) => [name, mine.get(s.id) ?? s]))
  for (const s of libraryStickers(lib)) if (!out.has(s.name)) out.set(s.name, s)
  return out
}

/** Stretches where `:x:` is only text: code, and links. */
const literalRanges = (text: string): ReadonlyArray<readonly [number, number]> => [
  ...highlightMarkdown(text)
    .filter((s) => s.kind === "code" || s.kind === "codeblock")
    .map((s) => [s.from, s.to] as const),
  ...[...text.matchAll(/https?:\/\/\S+/gi)].map((m) => [m.index, m.index + m[0].length] as const),
]

export interface StickerToken {
  readonly start: number
  readonly end: number
  readonly sticker: Sticker
}

/** Every `:name:` of the text that names a sticker I have, outside code and links. */
export const stickerTokens = (text: string, picks: StickerPicks, lib: StickerLibrary): ReadonlyArray<StickerToken> => {
  if (!text.includes(":")) return []
  const names = byName(picks, lib)
  if (names.size === 0) return []
  const literal = literalRanges(text)
  const out: Array<StickerToken> = []
  for (let at = text.indexOf(":"); at >= 0; at = text.indexOf(":", at)) {
    NAME.lastIndex = at + 1
    const name = NAME.exec(text)?.[0]
    const end = at + 2 + (name?.length ?? 0)
    const sticker = name !== undefined && text[end - 1] === ":" ? names.get(name) : undefined
    if (sticker && !literal.some(([from, to]) => at < to && end > from)) {
      out.push({ start: at, end, sticker })
      at = end
      // An unknown `:30:` must not use up the colon that starts the next one: "10:30:cat:".
    } else at += 1
  }
  return out
}

export interface StickerBody {
  readonly body: string
  readonly stickers: ReadonlyArray<MessageSticker>
}

/**
 * A draft as it is sent: trimmed, each `:name:` replaced by its sticker's fallback emoji, with a span over it. Mentions
 * are read from the body by the server, so they sit right whatever a token's length was. Past MAX_MESSAGE_STICKERS the
 * emoji stays without a span.
 */
export const resolveStickers = (draft: string, picks: StickerPicks, lib: StickerLibrary): StickerBody => {
  const text = draft.trim()
  let body = ""
  let from = 0
  const stickers: Array<MessageSticker> = []
  for (const tok of stickerTokens(text, picks, lib)) {
    body += text.slice(from, tok.start)
    const emoji = tok.sticker.tags[0]!
    if (stickers.length < MAX_MESSAGE_STICKERS)
      stickers.push({ sticker: tok.sticker, start: body.length, end: body.length + emoji.length })
    body += emoji
    from = tok.end
  }
  return { body: body + text.slice(from), stickers }
}

/** A body whose stickers were edited since: each `fresh` one takes its new emoji, and the spans move along. */
export const refitStickers = (b: StickerBody, fresh: ReadonlyArray<Sticker>): StickerBody => {
  const now = new Map(fresh.map((s) => [s.id as string, s]))
  let body = ""
  let from = 0
  const stickers = b.stickers.map((s) => {
    const sticker = now.get(s.sticker.id)
    const emoji = sticker ? sticker.tags[0]! : b.body.slice(s.start, s.end)
    body += b.body.slice(from, s.start)
    const start = body.length
    body += emoji
    from = s.end
    return { sticker: sticker ?? s.sticker, start, end: body.length }
  })
  return { body: body + b.body.slice(from), stickers }
}

/** One sticker sent big: its fallback emoji, covered whole. */
export const bigSticker = (sticker: Sticker): StickerBody => ({
  body: sticker.tags[0]!,
  stickers: [{ sticker, start: 0, end: sticker.tags[0]!.length }],
})

/** What `messages.send` and `messages.edit` take. */
export const spansOf = (stickers: ReadonlyArray<MessageSticker>): ReadonlyArray<StickerSpan> =>
  stickers.map((s) => ({ stickerId: s.sticker.id, start: s.start, end: s.end }))

/**
 * The token name a sticker takes in a draft: its own, or `name_2`, `name_3`… when another sticker holds that name in
 * the draft, or (`taken`) the text already says `:name:` as plain words.
 */
export const pickName = (
  sticker: Sticker,
  picks: StickerPicks,
  taken: (name: string) => boolean = () => false,
): string => {
  const free = (name: string) => (picks[name] ? picks[name].id === sticker.id : !taken(name))
  if (free(sticker.name)) return sticker.name
  for (let n = 2; ; n++) {
    const name = `${sticker.name.slice(0, 31 - String(n).length)}_${n}`
    if (free(name)) return name
  }
}

/** A sent message as a draft to edit: each sticker back to `:name:`, and what those names stand for. */
export const draftOfMessage = (
  m: Pick<Message, "body" | "stickers">,
): { readonly text: string; readonly picks: StickerPicks } => {
  const picks: Record<string, Sticker> = {}
  let text = ""
  let from = 0
  for (const s of m.stickers.toSorted((a, b) => a.start - b.start)) {
    if (s.start < from || s.end > m.body.length) continue
    const name = pickName(s.sticker, picks, (n) => m.body.includes(`:${n}:`))
    picks[name] = s.sticker
    text += `${m.body.slice(from, s.start)}:${name}:`
    from = s.end
  }
  return { text: text + m.body.slice(from), picks }
}

// ---- suggestions ------------------------------------------------------------------------------

/** The `:na` being typed at the end of the draft (2 letters or more), if any. */
export const stickerQuery = (draft: string): { readonly query: string; readonly start: number } | null => {
  const m = /(^|[^a-z0-9_:]):([a-z0-9_]{2,32})$/i.exec(draft)
  return m ? { query: m[2]!.toLowerCase(), start: m.index + m[1]!.length } : null
}

/** Stickers whose name, or a word of it, starts with the query; whole names first, at most 8. */
export const stickerCandidates = (lib: StickerLibrary, query: string): ReadonlyArray<Sticker> => {
  const all = libraryStickers(lib)
  const parts = all.filter((s) => s.name.split("_").some((part) => part.startsWith(query)))
  return uniqueById([...all.filter((s) => s.name.startsWith(query)), ...parts]).slice(0, 8)
}

/** An emoji without what only changes its look: skin tone and the "draw as emoji" mark. */
const plainEmoji = (s: string) => s.replace(/\uFE0F|[\u{1F3FB}-\u{1F3FF}]/gu, "")

/** Where `tag` starts when the text ends with that emoji (in any skin tone), else null. */
const endsWithEmoji = (text: string, tag: string): number | null => {
  const want = plainEmoji(tag)
  if (want === "") return null
  for (let at = text.length - 1; at >= Math.max(0, text.length - 24); at--) {
    if (plainEmoji(text.slice(at)) !== want) continue
    // 🌈 at the end of 🏳️‍🌈 is not a 🌈.
    return text[at - 1] === "\u200D" ? null : at
  }
  return null
}

/** Stickers tagged with the emoji the draft ends with, and where that emoji starts; null when there are none. */
export const emojiSuggestions = (
  draft: string,
  lib: StickerLibrary,
): { readonly start: number; readonly stickers: ReadonlyArray<Sticker> } | null => {
  let start: number | null = null
  const stickers: Array<Sticker> = []
  for (const s of libraryStickers(lib))
    for (const tag of s.tags) {
      const at = endsWithEmoji(draft, tag)
      if (at === null) continue
      start = at
      stickers.push(s)
      break
    }
  return start === null ? null : { start, stickers: stickers.slice(0, 12) }
}

/** The Stickers tab's search: by name, by an emoji it matches, or by its pack's name. */
export const searchStickers = (lib: StickerLibrary, query: string): ReadonlyArray<Sticker> => {
  const q = query.trim().toLowerCase().replace(/^:|:$/g, "")
  if (q === "") return []
  const name = q.replace(/\s+/g, "_")
  const packs = new Set(allPacks(lib).flatMap((p) => (p.name.toLowerCase().includes(q) ? [p.id as string] : [])))
  const emoji = plainEmoji(q)
  const all = libraryStickers(lib)
  const named = all.filter((s) => s.name.includes(name))
  const tagged = all.filter((s) => s.tags.some((x) => plainEmoji(x) === emoji))
  return uniqueById([...named, ...tagged, ...all.filter((s) => packs.has(s.packId))])
}

/** Recently used stickers (ids kept on this device, newest first) that are still mine to send. */
export const recentStickers = (lib: StickerLibrary, ids: ReadonlyArray<string>): ReadonlyArray<Sticker> => {
  const all = new Map(libraryStickers(lib).map((s) => [s.id as string, s]))
  return ids.flatMap((id) => all.get(id) ?? [])
}

// ---- messages ---------------------------------------------------------------------------------

/** The sticker a message shows big: its whole body is that one sticker, with no photo, poll or story around it. */
export const bigStickerOf = (m: Pick<Message, "body" | "stickers" | "content" | "story">): Sticker | null =>
  m.content === null && m.story === null && isStickerOnly(m.body, m.stickers) ? m.stickers[0]!.sticker : null

/** The body cut at its stickers, for text drawn without Markdown (a message on its way). */
export const splitStickers = (b: StickerBody): ReadonlyArray<string | Sticker> => {
  const out: Array<string | Sticker> = []
  let from = 0
  for (const s of b.stickers) {
    if (s.start > from) out.push(b.body.slice(from, s.start))
    out.push(s.sticker)
    from = s.end
  }
  if (from < b.body.length) out.push(b.body.slice(from))
  return out
}

/** One kind of reaction: a sticker's id, or the emoji. */
export const reactionKey = (r: Pick<Reaction, "emoji" | "sticker">): string => r.sticker?.id ?? r.emoji

// ---- links ------------------------------------------------------------------------------------

/**
 * The pack a message links to (`https://<server>/stickers/sp_…`), if any. With `servers` (origins), only a link to one
 * of them: another Nawah server's packs aren't here to show.
 */
export const packLinkIn = (body: string, servers: ReadonlyArray<string> | null = null): string | null => {
  const hosts = servers?.map((s) => s.replace(/^https?:\/\//i, "").toLowerCase())
  for (const m of body.matchAll(/https?:\/\/([^\s/]+)\/stickers\/(sp_[0-9a-f-]{36})(?![0-9a-f-])/gi))
    if (!hosts || hosts.includes(m[1]!.toLowerCase())) return m[2]!
  return null
}

// ---- making one -------------------------------------------------------------------------------

/** A name for `:name:` out of a file's name: "Laughing Cat.PNG" → "laughing_cat"; "sticker" when nothing is left. */
export const stickerNameFrom = (fileName: string): string => {
  const name = fileName
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32)
  return name.length >= 2 ? name : "sticker"
}

/** The emoji in a file's name ("😂.webp", as packs are often saved), or null. */
export const emojiFrom = (fileName: string): string | null =>
  emojiIn(fileName).find((e) => Schema.is(StickerEmoji)(e.emoji))?.emoji ?? null

/** What typing in the name field keeps: lower case, "_" for a space, nothing `:name:` can't hold. */
export const stickerNameInput = (raw: string): string =>
  raw
    .toLowerCase()
    .replace(/[\s-]+/g, "_")
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, 32)

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n))

/**
 * How long one round of an animated GIF, APNG or WebP lasts, in ms; null for a still picture or any other file. Read
 * from the file itself: a browser's canvas keeps one frame, so whoever crops must know first.
 */
export const animationMs = (b: Uint8Array): number | null => {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  // Browsers slow frames under 20 ms down to 100 ms.
  const frame = (ms: number) => (ms < 20 ? 100 : ms)
  let frames = 0
  let total = 0
  try {
    if (ascii(b, 0, 3) === "GIF") {
      let at = 13 + (b[10]! & 0x80 ? 3 << ((b[10]! & 7) + 1) : 0)
      let delay = 0
      const skipBlocks = () => {
        while (at < b.length && b[at] !== 0) at += b[at]! + 1
        at += 1
      }
      while (at < b.length && b[at] !== 0x3b) {
        if (b[at] === 0x21) {
          if (b[at + 1] === 0xf9) delay = v.getUint16(at + 4, true) * 10
          at += 2
          skipBlocks()
        } else if (b[at] === 0x2c) {
          frames += 1
          total += frame(delay)
          at += 10 + (b[at + 9]! & 0x80 ? 3 << ((b[at + 9]! & 7) + 1) : 0) + 1
          skipBlocks()
        } else break
      }
    } else if (ascii(b, 1, 3) === "PNG") {
      for (let at = 8; at + 8 <= b.length; at += 12 + v.getUint32(at)) {
        const type = ascii(b, at + 4, 4)
        if (type === "IDAT" && frames === 0) return null
        if (type === "acTL") frames = v.getUint32(at + 8)
        if (type === "fcTL") total += frame((v.getUint16(at + 28) * 1000) / (v.getUint16(at + 30) || 100))
      }
    } else if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") {
      for (let at = 12; at + 8 <= b.length;) {
        const size = v.getUint32(at + 4, true)
        if (ascii(b, at, 4) === "ANMF") {
          frames += 1
          total += frame(v.getUint32(at + 20, true) & 0xffffff)
        }
        at += 8 + size + (size & 1)
      }
    }
  } catch {
    // A cut-off file: what was read so far.
  }
  return frames > 1 ? Math.round(total) : null
}

/** A Lottie file's size, or null when the JSON isn't one. */
export const lottieSize = (json: string): { readonly width: number; readonly height: number } | null => {
  try {
    const v = JSON.parse(json) as { w?: unknown; h?: unknown; layers?: unknown }
    return typeof v.w === "number" && typeof v.h === "number" && Array.isArray(v.layers)
      ? { width: Math.round(v.w), height: Math.round(v.h) }
      : null
  } catch {
    return null
  }
}
