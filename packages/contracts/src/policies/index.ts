// The text of a server's policies (specs/policies/SPEC.md §2): Nawah's own words, filled in from what its owner set.
// Not in the package's main export: the app gets a page from the server, so the text stays out of its bundle.
import type { PolicyBlock, PolicyDoc, PolicyLang, PolicyNotice, PolicyPage, PolicySpan } from "../policy.ts"
import { ar } from "./ar.ts"
import { en } from "./en.ts"

/** Raise it with an important change to the text: everybody is asked to agree again. */
export const POLICY_TEXT_VERSION = 1

/** What the text needs to know. Whatever is null leaves its sentence out. */
export interface PolicyFacts {
  readonly operator: string
  readonly contact: string
  readonly childSafety: string
  /** Country codes, `SA`. */
  readonly country: string | null
  readonly hostCountry: string | null
  readonly host: string | null
  readonly fileHost: string | null
  /** Who sends the server's email; null when it sends none. */
  readonly emailService: string | null
  readonly backupDays: number | null
  readonly logDays: number | null
  readonly authority: string | null
  readonly liability: string | null
  /** `2027-01-01`. */
  readonly effective: string | null
  /** The operator also publishes the app in the stores. */
  readonly publisher: boolean
  /** The address of the server's app, `https://chat.example`. */
  readonly site: string
  readonly sessionDays: number
  /** Older messages are deleted; null keeps them. */
  readonly keepDays: number | null
  readonly channels: boolean
  readonly stories: boolean
  /** The owner's own pages, in place of ours. */
  readonly privacyUrl: string | null
  readonly termsUrl: string | null
}

/** Facts as they go into a sentence: names set apart, so neither direction nor a `|` in one breaks the line. */
export interface Filled extends Omit<PolicyFacts, "country" | "hostCountry"> {
  readonly country: string | null
  readonly hostCountry: string | null
  /** `[name@example.com](mailto:…)`. */
  readonly contactLink: string
  readonly childSafetyLink: string
  /** The server's address without its scheme. */
  readonly siteName: string
  readonly https: boolean
}
export interface PolicyText {
  readonly titles: Readonly<Record<PolicyPage, string>>
  readonly effective: (date: string) => string
  /** Over the text, before a change starts. */
  readonly notice: (date: string, what: string) => string
  /** In place of a page that the owner has elsewhere. */
  readonly elsewhere: (operator: string, title: string, url: string) => string
  readonly pages: Readonly<Record<PolicyPage, (f: Filled) => string>>
}

/** `text` when there is something to say. */
export const when = (is: unknown, text: string) => (is === null || is === false ? OMITTED : text)
/** A line with nothing else on it goes, and doesn't end its list or table. */
const OMITTED = "\ue00f"

// The text is written with a little Markdown: "## " headings, "- " lists, "| a | b |" tables (the first row is the head),
// **bold** and [links](/terms). A blank line ends a block.
const SIGNS = "|[]()*\n"
const hide = (s: string) => s.replace(/[|[\]()*\n]/g, (c) => String.fromCharCode(0xe000 + SIGNS.indexOf(c)))
const show = (s: string) => s.replace(/[\ue000-\ue007]/g, (c) => SIGNS[c.charCodeAt(0) - 0xe000]!)
const name = (s: string) => `\u2068${hide(s)}\u2069`

const SPAN = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)]+)\)/g
const lineOf = (text: string): ReadonlyArray<PolicySpan> => {
  const out: Array<PolicySpan> = []
  let at = 0
  for (const m of text.matchAll(SPAN)) {
    if (m.index > at) out.push({ text: show(text.slice(at, m.index)) })
    out.push(m[1] !== undefined ? { text: show(m[1]), bold: true } : { text: show(m[2]!), href: show(m[3]!) })
    at = m.index + m[0].length
  }
  if (at < text.length) out.push({ text: show(text.slice(at)) })
  return out
}
const cells = (row: string) =>
  row
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim())

export const parsePolicy = (source: string): ReadonlyArray<PolicyBlock> =>
  source
    .replace(/^\ue00f\n/gm, "")
    .replaceAll(OMITTED, "")
    .split(/\n\s*\n/)
    .map((b) =>
      b
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean),
    )
    .flatMap((lines): ReadonlyArray<PolicyBlock> => {
      const first = lines[0]
      if (first === undefined) return []
      if (first.startsWith("## ")) return [{ type: "heading", text: show(first.slice(3)) }]
      if (first.startsWith("- ")) return [{ type: "list", items: lines.map((l) => lineOf(l.slice(2))) }]
      if (first.startsWith("|"))
        return [{ type: "table", head: cells(first).map(show), rows: lines.slice(1).map((l) => cells(l).map(lineOf)) }]
      return [{ type: "text", line: lineOf(lines.join(" ")) }]
    })

const TAG: Readonly<Record<PolicyLang, string>> = { en: "en-GB", ar: "ar-u-ca-gregory-nu-latn" }
const TEXT: Readonly<Record<PolicyLang, PolicyText>> = { en, ar }

const fill = (f: PolicyFacts, lang: PolicyLang): Filled => {
  const country = (code: string | null) =>
    code === null ? null : name(new Intl.DisplayNames([TAG[lang]], { type: "region" }).of(code) ?? code)
  const mail = (address: string) => `[${name(address)}](mailto:${hide(address)})`
  const put = (s: string | null) => (s === null ? null : name(s))
  return {
    ...f,
    operator: name(f.operator),
    contactLink: mail(f.contact),
    childSafetyLink: mail(f.childSafety),
    country: country(f.country),
    hostCountry: country(f.hostCountry),
    host: put(f.host),
    fileHost: put(f.fileHost),
    emailService: put(f.emailService),
    authority: put(f.authority),
    liability: put(f.liability),
    siteName: name(f.site.replace(/^https?:\/\//, "")),
    https: f.site.startsWith("https://"),
  }
}

/** One page of a server, in one language. `notice`: a change that is still ahead; it stands first. */
export const policyDoc = (
  page: PolicyPage,
  facts: PolicyFacts,
  lang: PolicyLang,
  notice: PolicyNotice | null = null,
): PolicyDoc => {
  const text = TEXT[lang]
  const own = { privacy: facts.privacyUrl, terms: facts.termsUrl }
  const url = page === "privacy" || page === "terms" ? own[page] : null
  const f = fill(facts, lang)
  const dated = (day: string) =>
    new Intl.DateTimeFormat(TAG[lang], { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`))
  let n = 0
  const source =
    url !== null
      ? text.elsewhere(f.operator, text.titles[page], hide(url))
      : text.pages[page](f)
          // "## # Age" is numbered here, so a section that is left out leaves no gap.
          .replace(/^## # /gm, () => `## ${++n}. `)
          // The owner's own pages, wherever ours are named.
          .replaceAll("](/privacy)", `](${hide(own.privacy ?? "/privacy")})`)
          .replaceAll("](/terms)", `](${hide(own.terms ?? "/terms")})`)
  return {
    page,
    lang,
    title: text.titles[page],
    effective:
      facts.effective === null || url !== null || page === "support" ? null : text.effective(dated(facts.effective)),
    blocks: parsePolicy(
      notice === null || page === "support"
        ? source
        : `${text.notice(dated(notice.from), name(notice[lang]))}\n\n${source}`,
    ),
  }
}
