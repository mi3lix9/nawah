// The emoji panel's full set: every Unicode emoji with its name, search words and skin tones. The data (emojiData.ts,
// generated) is loaded when a panel first opens, so it stays out of the first bundle. Pure otherwise.
import { Option, Schema } from "effect"
import { EMOJI_CATEGORIES, type Emoji } from "./emoji.ts"
import { tClient } from "./messages.ts"

export interface SetEmoji extends Emoji {
  /** Its Unicode name: "thumbs up". */
  readonly name: string
  /** How many of `words`, from the first, are the name's. */
  readonly named: number
  /** The emoji version that added it; an older font can't draw it. */
  readonly version: number
  /** It with a * where its skin tone goes; absent when it has none. */
  readonly toned?: string
  /** For two people: it with a * for each one's skin tone. */
  readonly pair?: string
}

export const EMOJI_SECTIONS = [
  { id: "smileys", icon: "😀", label: () => tClient("emoji.smileys") },
  { id: "nature", icon: "🐻", label: () => tClient("emoji.nature") },
  { id: "food", icon: "🍔", label: () => tClient("emoji.food") },
  { id: "activity", icon: "⚽", label: () => tClient("emoji.activity") },
  { id: "travel", icon: "🚗", label: () => tClient("emoji.travel") },
  { id: "objects", icon: "💡", label: () => tClient("emoji.objects") },
  { id: "symbols", icon: "🔣", label: () => tClient("emoji.symbols") },
  { id: "flags", icon: "🏳️", label: () => tClient("emoji.flags") },
] as const

export type EmojiSectionId = (typeof EMOJI_SECTIONS)[number]["id"]

export type EmojiSet = ReadonlyArray<{ readonly id: EmojiSectionId; readonly emojis: ReadonlyArray<SetEmoji> }>

/** Lower-case words, without accents: "Côte d’Ivoire" → cote, d, ivoire. scripts/emoji-data.ts uses it too. */
export const emojiWords = (s: string): ReadonlyArray<string> =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}+-]+|-(?!\d)/u)
    .filter(Boolean)

/** Reads emojiData.ts's text. */
export const parseEmojiSet = (data: string): EmojiSet =>
  data
    // "#food" starts a section; "#️⃣|…" is an emoji.
    .split(/^#(?=[a-z])/m)
    .slice(1)
    .map((block) => {
      const [id, ...lines] = block.trim().split("\n")
      return {
        id: id as EmojiSectionId,
        emojis: lines.map((line) => {
          const [char, name, more, version, toned, pair] = line.split("|")
          const own = emojiWords(name!)
          return {
            char: char!,
            name: name!,
            named: own.length,
            words: more ? [...own, ...more.split(" ")] : own,
            version: Number(version),
            ...(toned ? { toned } : {}),
            ...(pair ? { pair } : {}),
          }
        }),
      }
    })

let loaded: Promise<EmojiSet> | null = null

/** The small built-in set (emoji.ts), for when the full one can't be fetched. */
const small = (): EmojiSet =>
  EMOJI_CATEGORIES.map((c) => ({
    id: c.id as EmojiSectionId,
    emojis: c.emojis.map((e) => ({ ...e, name: e.words.join(" "), named: 1, version: 0 })),
  }))

/** The full set, fetched once. Offline or after a new deploy the file can be missing: the small set, and it tries again next time. */
export const loadEmojiSet = (): Promise<EmojiSet> =>
  (loaded ??= import("./emojiData.ts").then((m) => parseEmojiSet(m.EMOJI_DATA))).catch(() => {
    loaded = null
    return small()
  })

/**
 * Emojis whose words start with every word of the query, best first: the whole name, then names that start with it,
 * then other name matches, then the other search words. An emoji itself finds its entry.
 */
export const searchEmojiSet = (set: EmojiSet, query: string): ReadonlyArray<SetEmoji> => {
  const all = set.flatMap((s) => s.emojis)
  const parts = emojiWords(query.replace(/_/g, " "))
  if (parts.length === 0) {
    const found = query.trim() === "" ? undefined : findEmoji(set, query.trim())
    return found ? [found] : []
  }
  const whole = parts.join(" ")
  const ranks: [Array<SetEmoji>, Array<SetEmoji>, Array<SetEmoji>, Array<SetEmoji>] = [[], [], [], []]
  for (const e of all) {
    if (!parts.every((p) => e.words.some((w) => w.startsWith(p)))) continue
    const name = e.words.slice(0, e.named)
    const joined = name.join(" ")
    const rank =
      joined === whole
        ? 0
        : joined.startsWith(whole)
          ? 1
          : parts.every((p) => name.some((w) => w.startsWith(p)))
            ? 2
            : 3
    ranks[rank].push(e)
  }
  return ranks.flat()
}

/** Skin tones, light to dark; a tone code is their 1-based digits: "3", or "15" for two people. "" is no tone. */
const TONES = ["🏻", "🏼", "🏽", "🏾", "🏿"]

/** The emoji in a skin tone; itself when it has no such one. */
export const tonedEmoji = (e: SetEmoji, tone: string | undefined): string => {
  if (!tone || !/^[1-5]{1,2}$/.test(tone)) return e.char
  const template = tone.length === 1 ? e.toned : e.pair
  if (!template) return e.char
  let i = 0
  return template.replace(/\*/g, () => TONES[Number(tone[Math.min(i++, tone.length - 1)]) - 1]!)
}

/** The tones to choose from, in rows: none and the five, then for two people each pair of different ones. */
export const toneChoices = (e: SetEmoji): ReadonlyArray<ReadonlyArray<string>> => {
  const digits = ["1", "2", "3", "4", "5"]
  if (!e.toned) return []
  const first = [["", ...digits]]
  return e.pair ? [...first, ...digits.map((a) => digits.filter((b) => b !== a).map((b) => a + b))] : first
}

/** "medium skin tone", "light skin tone, dark skin tone" or "no skin tone". */
export const toneLabel = (tone: string): string =>
  tone === ""
    ? tClient("emoji.tone.0")
    : [...tone].map((d) => tClient(`emoji.tone.${d as "1" | "2" | "3" | "4" | "5"}`)).join(", ")

const bare = (s: string) => s.replace(/\uFE0F/g, "")

const indexes = new WeakMap<EmojiSet, ReadonlyMap<string, SetEmoji>>()

/** The entry of an emoji as it was picked, in any skin tone. */
export const findEmoji = (set: EmojiSet, char: string): SetEmoji | undefined => {
  let index = indexes.get(set)
  if (!index) {
    const all = new Map<string, SetEmoji>()
    for (const { emojis } of set)
      for (const e of emojis) for (const tone of ["", ...toneChoices(e).flat()]) all.set(bare(tonedEmoji(e, tone)), e)
    indexes.set(set, (index = all))
  }
  return index.get(bare(char))
}

/** Emoji → the tone code last picked for it. */
export type EmojiTones = Readonly<Record<string, string>>

/** Remembers `tone` for `char` ("" forgets it). */
export const rememberTone = (tones: EmojiTones, char: string, tone: string): EmojiTones => {
  const { [char]: _, ...rest } = tones
  return tone === "" ? rest : { ...rest, [char]: tone }
}

/** Saved tones (device storage); none when missing or malformed. */
export const parseTones = (raw: string | null): EmojiTones =>
  raw === null
    ? {}
    : Option.getOrElse(
        Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Record(Schema.String, Schema.String)))(raw),
        () => ({}),
      )
