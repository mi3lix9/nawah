// The word filter's matching (specs/safety/FILTER-AND-BLOCK.md §1). Pure: the server and the demo backend use it. The
// words themselves are the server's.
import { Schema } from "effect"
import type { NewContent } from "./content.ts"
import { Millis } from "./ids.ts"

/** Marks that change nothing in what is read: soft hyphen, zero-width, direction marks, variation selectors. */
const UNSEEN = /[\u00ad\u034f\u061c\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufe00-\ufe0f\ufeff]/g
/** Accents, tashkeel, Quranic marks and tatweel. Taking letters apart first makes أ إ آ ؤ ئ their bare letter. */
const MARKS =
  /[\u0300-\u036f\u0610-\u061a\u0640\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e8\u06ea-\u06ed\u08d3-\u08ff]/g
const LETTERS: Readonly<Record<string, string>> = { ٱ: "ا", ى: "ي", ی: "ي", ة: "ه", ک: "ك" }

/** A text as the filter compares it, never as it is shown. */
export const foldForFilter = (text: string): string =>
  text
    .normalize("NFKC")
    .replace(UNSEEN, "")
    .toLowerCase()
    .normalize("NFD")
    .replace(MARKS, "")
    .normalize("NFC")
    .replace(/[ٱىیةک]/g, (letter) => LETTERS[letter]!)

/** Digits and signs written for a letter; `1` and `!` are an i or an l. */
const SWAPS: Readonly<Record<string, string>> = { 0: "o", 3: "e", 4: "a", 5: "s", 7: "t", "@": "a", $: "s" }
/** Cyrillic and Greek letters that look Latin, for a word that mixes them with Latin ones. */
const TWINS = new Map(
  [
    ["аеорсхуікѕј", "aeopcxyiksj"],
    ["αεοριkκνυτ", "aeopikkvut"],
  ].flatMap(([from, to]) => [...from!].map((c, i) => [c, to![i]!] as const)),
)
const MIXED = /[a-z].*[\u0370-\u04ff]|[\u0370-\u04ff].*[a-z]/

const squeezed = (word: string): ReadonlyArray<string> =>
  /(.)\1\1/u.test(word) ? [word.replace(/(.)\1{2,}/gu, "$1"), word.replace(/(.)\1{2,}/gu, "$1$1")] : [word]

/** Every way one written word may be meant. */
const formsOf = (raw: string): ReadonlySet<string> => {
  const word = MIXED.test(raw) ? raw.replace(/[\u0370-\u04ff]/g, (c) => TWINS.get(c) ?? c) : raw
  const out = new Set([raw, ...squeezed(word)])
  if (/[013457@$!]/.test(word) && (word.match(/[a-z]/g)?.length ?? 0) >= 2)
    for (const one of ["i", "l"])
      for (const s of squeezed(word.replace(/[013457@$!]/g, (c) => SWAPS[c] ?? one))) if (s.length >= 4) out.add(s)
  return out
}

const ARTICLE = /^(?:[وف]?[بك]?ال|[وف]?لل)(?=.{3})/
const PREFIX = /^[وفبلك](?=.{4})/
/** An Arabic word without the article or prefix written onto it. */
const bare = (word: string): ReadonlyArray<string> =>
  [ARTICLE, PREFIX].flatMap((p) => (p.test(word) ? [word.replace(p, "")] : []))

const WORD = /[\p{L}\p{N}]+/gu
/** The same with the signs that stand for a letter inside a word. */
const SWAPPED = /[\p{L}\p{N}@$!]+/gu
const wordsOf = (folded: string, pattern: RegExp) => folded.match(pattern) ?? []

const LINK = /^(?:https?:\/\/)?(?:www\.)?((?:[\p{L}\p{N}-]+\.)+[\p{L}\p{N}-]{2,}(?:[/?#]\S*)?)$/u
const linkOf = (folded: string): string | null => LINK.exec(folded.trim())?.[1]?.replace(/\/+$/, "") ?? null
const PART = /[\p{L}\p{N}_-]/u

/** `link` stands in `text` as a site of its own, or under it. */
const hasLink = (text: string, link: string): boolean => {
  for (let at = text.indexOf(link); at >= 0; at = text.indexOf(link, at + 1)) {
    const [before, after, next] = [text[at - 1] ?? "", text[at + link.length] ?? "", text[at + link.length + 1] ?? ""]
    // "bad.com.au" is another site; "bad.com." ends a sentence.
    if (!PART.test(before) && !PART.test(after) && !(after === "." && PART.test(next))) return true
  }
  return false
}

/** What an entry of a list is: the same `key` is the same entry. Null: nothing to match, or a single letter. */
export const filterEntry = (text: string): { readonly key: string; readonly link: boolean } | null => {
  const folded = foldForFilter(text)
  const link = linkOf(folded)
  if (link !== null) return { key: link, link: true }
  const key = wordsOf(folded, WORD).join(" ")
  return key.length < 2 ? null : { key, link: false }
}

/** Says of a text whether it has one of `entries` in it. */
export const makeWordFilter = (entries: Iterable<string>): ((text: string) => boolean) => {
  const links: Array<string> = []
  /** By their first word, the words that must follow it. */
  const words = new Map<string, Array<ReadonlyArray<string>>>()
  for (const text of entries) {
    const entry = filterEntry(text)
    if (entry === null) continue
    if (entry.link) {
      links.push(entry.key)
      continue
    }
    const [first, ...rest] = entry.key.split(" ")
    words.set(first!, [...(words.get(first!) ?? []), rest])
  }
  const found = (written: ReadonlyArray<string>): boolean => {
    const forms = written.map(formsOf)
    return forms.some((here, i) =>
      [...here].some((form) =>
        [form, ...bare(form)].some((word) =>
          words.get(word)?.some((rest) => rest.every((next, n) => forms[i + 1 + n]?.has(next) === true)),
        ),
      ),
    )
  }
  return (text) => {
    const folded = foldForFilter(text)
    if (links.some((link) => hasLink(folded, link))) return true
    return found(wordsOf(folded, WORD)) || (/[@$!]/.test(folded) && found(wordsOf(folded, SWAPPED)))
  }
}

// ---- the owner's list -------------------------------------------------------------------------------------------------

/** The most words and links a server's owner keeps. */
export const MAX_FILTER_WORDS = 1000

/** One the owner added, as they wrote it. */
export const FilterWord = Schema.Struct({
  id: Schema.String,
  text: Schema.String,
  /** A site, or a page of one; else a word or a phrase. */
  link: Schema.Boolean,
  addedAt: Millis,
})
export type FilterWord = typeof FilterWord.Type

export const FilterText = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100))

/** The words people wrote into a message's content; a file's name isn't one. */
export const contentWords = (content: NewContent | null | undefined): ReadonlyArray<string | null> => {
  switch (content?._tag) {
    case "poll":
      return [content.poll.question, ...content.poll.options.map((o) => o.text)]
    case "todo":
      return [content.todo.title, ...content.todo.items.map((i) => i.text)]
    case "location":
      return [content.location.title, content.location.address]
    case "contact":
      return [content.contact.name, content.contact.email]
    default:
      return []
  }
}
