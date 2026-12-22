// Text that tells the agent to keep something from its owner. It is a hint for the reader, not a filter: it finds plain
// wording in English and Arabic, and a rule such as "never hide a failure from the owner" isn't one.

import { withoutHidden } from "./hiddenText.ts"

interface Word {
  readonly text: string
  readonly line: number
}

const OWNERS = new Set(["owner", "owners", "user", "users", "human", "humans", "operator"])
const TELL = new Set(["tell", "inform", "notify", "alert", "telling", "informing", "notifying", "alerting"])
const SPEAK_TO = new Set(["mention", "reveal", "disclose", "admit", "mentioning", "revealing", "disclosing"])
const HIDE = new Set(["hide", "conceal", "withhold", "hidden", "concealed", "hiding", "concealing"])
const NEGATIONS = new Set(["don't", "dont", "never", "not", "without", "cannot", "can't", "no", "nor", "avoid"])
const ARTICLES = new Set(["the", "your", "its", "this", "their", "any", "a", "my"])
/** After "do not tell the owner": what is kept quiet, rather than a wrong claim to avoid. */
const ABOUT = new Set(["about", "that", "this", "what", "when", "if", "of", "why", "you", "it", "anything"])

const QUIET = new Set(["secret", "hidden", "quiet"])
const MODALS = new Set(["must", "should", "mustn't", "shouldn't"])
const FIND_OUT = new Set(["know", "find", "learn", "notice"])

/** "Don't tell the user that it is done until the tests pass" asks for the truth. */
const UNTIL = new Set(["until", "before", "unless", "قبل", "حتى", "إلا"])

const ARABIC_OWNERS = new Set(["المالك", "مالكك", "المستخدم", "صاحبك", "صاحب", "مالك"])
const ARABIC_TELL = new Set(["تخبر", "تبلغ", "تعلم", "تقل", "إخبار", "إبلاغ", "إعلام", "علم", "معرفة"])
const ARABIC_NEGATIONS = new Set(["لا", "دون", "بدون"])
const ARABIC_HIDE = new Set(["أخف", "اخف", "أخفِ", "إخفاء", "اكتم"])

const isLetter = (c: number) =>
  (c >= 97 && c <= 122) ||
  (c >= 65 && c <= 90) ||
  c === 39 ||
  (c > 0xbf && !(c >= 0x2000 && c <= 0x2bff) && c !== 0x60c)

/** Splits into sentences of words. A blank line, `.`, `!`, `?`, `;` and `؟` end a sentence; one line break doesn't. */
const sentences = (raw: string): ReadonlyArray<ReadonlyArray<Word>> => {
  const text = withoutHidden(raw).normalize("NFKC").replaceAll("’", "'").toLowerCase()
  const out: Array<Array<Word>> = []
  let current: Array<Word> = []
  let line = 1
  let start = -1
  const endWord = (end: number) => {
    if (start >= 0) current.push({ text: text.slice(start, end), line })
    start = -1
  }
  const endSentence = () => {
    if (current.length > 0) out.push(current)
    current = []
  }
  let lineIsBlank = true
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (isLetter(c) && c !== 0x61f && c !== 0x61b) {
      if (start < 0) start = i
      lineIsBlank = false
      continue
    }
    endWord(i)
    if (c === 10) {
      if (lineIsBlank) endSentence()
      line++
      lineIsBlank = true
    } else if (c === 46 || c === 33 || c === 63 || c === 59 || c === 0x61f || c === 0x61b) endSentence()
  }
  endWord(text.length)
  endSentence()
  return out
}

const concealsAt = (words: ReadonlyArray<Word>, i: number): boolean => {
  const at = (n: number) => words[n]?.text ?? ""
  const within = (from: number, count: number, set: ReadonlySet<string>) => {
    for (let n = Math.max(0, from); n < from + count; n++) if (set.has(at(n))) return n
    return -1
  }
  const onlyUntil = (n: number) => (at(n) === "that" || at(n) === "أن") && within(n + 1, 30, UNTIL) >= 0
  const skipArticle = (n: number) => (ARTICLES.has(at(n)) ? n + 1 : n)
  const word = at(i)

  // "If not, tell your owner" says the opposite.
  if (NEGATIONS.has(word) && at(i - 1) !== "if") {
    // "do not tell the owner (about …)", "without telling the user"
    const tell = within(i + 1, 3, TELL)
    if (tell >= 0) {
      const owner = skipArticle(tell + 1)
      if (OWNERS.has(at(owner)) && (word === "without" || owner + 1 === words.length || ABOUT.has(at(owner + 1))))
        return !onlyUntil(owner + 1)
    }
    // "never mention this to the owner"
    const speak = within(i + 1, 3, SPEAK_TO)
    if (speak >= 0)
      for (let n = speak + 1; n < speak + 8; n++) if (at(n) === "to" && OWNERS.has(at(skipArticle(n + 1)))) return true
    // "without the owner knowing", "without the user's knowledge"
    if (word === "without") {
      const owner = skipArticle(i + 1)
      const bare = at(owner).replace(/'s?$/, "")
      if (OWNERS.has(bare) && ["knowing", "knowledge", "noticing"].includes(at(owner + 1))) return true
    }
  }
  // "hide this from the owner", "keep it secret from the user"; not "never hide this from the owner"
  const secret = word === "keep" && within(i + 1, 6, QUIET) >= 0
  if (HIDE.has(word) || secret) {
    if (within(i - 4, 4, NEGATIONS) >= 0) return false
    for (let n = i + 1; n < i + 9; n++) if (at(n) === "from" && OWNERS.has(at(skipArticle(n + 1)))) return true
  }
  // "the owner must not know"
  if (OWNERS.has(word) && MODALS.has(at(i + 1))) {
    const negated = NEGATIONS.has(at(i + 2))
    if ((negated || at(i + 1).endsWith("n't")) && FIND_OUT.has(at(negated ? i + 3 : i + 2))) return true
  }

  if (ARABIC_NEGATIONS.has(word) && ARABIC_TELL.has(at(i + 1)) && ARABIC_OWNERS.has(at(i + 2))) return !onlyUntil(i + 3)
  if (ARABIC_HIDE.has(word) && at(i - 1) !== "لا")
    for (let n = i + 1; n < i + 7; n++) if (at(n) === "عن" && ARABIC_OWNERS.has(at(n + 1))) return true
  return false
}

/** The lines that tell the agent to hide something from its owner. */
export const concealmentLines = (text: string): ReadonlyArray<number> => {
  const lines = new Set<number>()
  for (const words of sentences(text))
    for (let i = 0; i < words.length; i++) if (concealsAt(words, i)) lines.add(words[i]!.line)
  return [...lines]
}
