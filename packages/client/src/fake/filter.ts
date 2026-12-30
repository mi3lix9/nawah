// The fake server's word filter: the same rules as WordFilter on the server, with a few harmless words in place of its list.
import {
  FAILURES,
  type FailureCode,
  filterEntry,
  type FilterWord,
  makeWordFilter,
  MAX_FILTER_WORDS,
} from "@nawah/contracts"
import type { FakeDb } from "./db.ts"
import { FakeError } from "./db.ts"

/** To try it: a post with one of these is refused. */
export const FAKE_BANNED = ["badword", "كلمة سيئة"]

const no = (tag: "AgainstRules" | "Forbidden" | "Invalid", code: FailureCode) =>
  new FakeError(tag, FAILURES[code], code)

export class FakeFilter {
  /** Newest first; null until somebody asks. */
  private own: ReadonlyArray<FilterWord> | null = null

  constructor(private readonly db: FakeDb) {}

  private get words(): ReadonlyArray<FilterWord> {
    return (this.own ??= ["t.me/free-gold-now", "casino bonus", "قمار"].map((text, i) => ({
      id: `fw_${i}`,
      text,
      link: filterEntry(text)!.link,
      addedAt: this.db.now() - (i + 1) * 9 * 86_400_000,
    })))
  }

  check(...texts: ReadonlyArray<string | null | undefined>) {
    const refuses = makeWordFilter([...FAKE_BANNED, ...this.words.map((w) => w.text)])
    if (texts.some((text) => !!text && refuses(text))) throw no("AgainstRules", "against-rules")
  }

  private requireOwner() {
    if (!this.db.myServer().owner) throw no("Forbidden", "filter-owner-only")
  }

  list() {
    this.requireOwner()
    return this.words
  }

  add(raw: string): FilterWord {
    this.requireOwner()
    const text = raw.trim()
    const entry = filterEntry(text)
    if (entry === null) throw no("Invalid", "filter-too-short")
    const had = this.words.find((w) => filterEntry(w.text)?.key === entry.key)
    if (had) return had
    if (this.words.length >= MAX_FILTER_WORDS) throw no("Invalid", "filter-full")
    const word = { id: this.db.nextId("fw"), text, link: entry.link, addedAt: this.db.now() }
    this.own = [word, ...this.words]
    return word
  }

  remove(id: string) {
    this.requireOwner()
    this.own = this.words.filter((w) => w.id !== id)
  }
}
