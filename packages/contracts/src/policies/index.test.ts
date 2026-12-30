import { describe, expect, it } from "vitest"
import { POLICY_PAGES, type PolicyBlock, type PolicyDoc } from "../policy.ts"
import { parsePolicy, policyDoc, type PolicyFacts } from "./index.ts"

const least: PolicyFacts = {
  operator: "Example Company",
  contact: "help@example.com",
  childSafety: "help@example.com",
  country: null,
  hostCountry: null,
  host: null,
  fileHost: null,
  emailService: null,
  backupDays: null,
  logDays: null,
  authority: null,
  liability: null,
  effective: null,
  publisher: false,
  site: "https://chat.example",
  sessionDays: 30,
  keepDays: null,
  channels: true,
  stories: true,
  privacyUrl: null,
  termsUrl: null,
}
const all: PolicyFacts = {
  ...least,
  childSafety: "children@example.com",
  country: "SA",
  hostCountry: "DE",
  host: "Example Hosting",
  fileHost: "Example Files",
  emailService: "Example Mail",
  backupDays: 14,
  logDays: 7,
  authority: "Example Authority",
  liability: "EUR 100",
  effective: "2027-01-31",
  publisher: true,
  keepDays: 90,
}
const LANGS = ["en", "ar"] as const

const linesOf = (b: PolicyBlock) =>
  b.type === "heading"
    ? [[{ text: b.text }]]
    : b.type === "text"
      ? [b.line]
      : b.type === "list"
        ? b.items
        : [b.head.map((text) => ({ text })), ...b.rows.flat()]
const spans = (doc: PolicyDoc) => doc.blocks.flatMap(linesOf).flat() as ReadonlyArray<{ text: string; href?: string }>
const said = (doc: PolicyDoc) =>
  spans(doc)
    .map((s) => s.text)
    .join("\n")
    .replace(/[\u2066-\u2069]/g, "")

describe("the policies of a server", () => {
  it("never show a bracket, a missing value or markup, whatever the owner filled in", () => {
    for (const facts of [least, all, { ...least, channels: false, stories: false }])
      for (const lang of LANGS)
        for (const page of POLICY_PAGES) {
          const text = said(policyDoc(page, facts, lang))
          expect(text, `${page} ${lang}`).not.toMatch(/[[\]]|null|undefined|\*\*|[\ue000-\ue0ff]| \.|\.\.|DRAFT|LAWYER/)
          expect(text.length).toBeGreaterThan(100)
        }
  })

  it("have the same parts in both languages", () => {
    const shape = (doc: PolicyDoc) =>
      doc.blocks.map((b) =>
        b.type === "list" ? b.items.length : b.type === "table" ? b.rows.map((r) => r.length) : b.type,
      )
    const links = (doc: PolicyDoc) => spans(doc).flatMap((s) => s.href ?? [])
    for (const facts of [least, all])
      for (const page of POLICY_PAGES) {
        const [en, ar] = LANGS.map((l) => policyDoc(page, facts, l)) as [PolicyDoc, PolicyDoc]
        expect(shape(ar), page).toEqual(shape(en))
        expect(links(ar), page).toEqual(links(en))
      }
  })

  it("every row of a table is as wide as its head", () => {
    for (const lang of LANGS)
      for (const b of policyDoc("privacy", all, lang).blocks)
        if (b.type === "table") for (const row of b.rows) expect(row.length).toBe(b.head.length)
  })

  it("leave a sentence out when its value is missing, without a gap in the numbers", () => {
    const text = said(policyDoc("privacy", least, "en"))
    for (const word of ["Backup", "hosting company", "Our server is in", "email you", "older than"])
      expect(text).not.toContain(word)
    for (const facts of [least, all])
      for (const page of ["privacy", "terms"] as const) {
        const numbers = policyDoc(page, facts, "en").blocks.flatMap((b) =>
          b.type === "heading" && /^\d/.test(b.text) ? [Number.parseInt(b.text)] : [],
        )
        expect(numbers).toEqual(numbers.map((_, i) => i + 1))
      }
    const full = said(policyDoc("privacy", all, "en"))
    expect(full).toContain("Example Hosting, Germany")
    expect(full).toContain("Up to 14 days")
    expect(said(policyDoc("terms", all, "ar"))).toContain("السعودية")
  })

  it("say that a File keeps the location inside it", () => {
    expect(said(policyDoc("privacy", least, "en"))).toContain(
      "sent as a File stays exactly as it is, with any location",
    )
    expect(said(policyDoc("privacy", least, "ar"))).toContain("يُرسَل كملف فيبقى كما هو تمامًا، مع أي موقع بداخله")
  })

  it("say what a Bot sees without asking, and where nobody can be asked", () => {
    const [en, ar] = [said(policyDoc("privacy", least, "en")), said(policyDoc("privacy", least, "ar"))]
    for (const words of ["still sees the members' names", "by email, Telegram", "Bots and AI companies"])
      expect(en).toContain(words)
    for (const words of ["أسماء أعضائها", "بالبريد أو Telegram", "البوتات وشركات الذكاء الاصطناعي"])
      expect(ar).toContain(words)
  })

  it("only the app's publisher speaks for the app", () => {
    const terms = said(policyDoc("terms", least, "en"))
    expect(terms).toContain("This server is run by Example Company")
    expect(terms).not.toContain("Apple")
    expect(said(policyDoc("terms", all, "en"))).toContain(
      "Nawah is made and published by Example Company, Saudi Arabia",
    )
  })

  it("say the date in the page's language", () => {
    expect(policyDoc("terms", all, "en").effective).toBe("Effective: 31 January 2027")
    expect(policyDoc("terms", all, "ar").effective).toMatch(/31 يناير 2027/)
    expect(policyDoc("terms", least, "en").effective).toBeNull()
  })

  it("say first what changes soon, on each page but Support", () => {
    const notice = { from: "2027-03-01", en: "We keep [logs](/x) longer.", ar: "نحتفظ بالسجلات مدة أطول." }
    const first = (page: (typeof POLICY_PAGES)[number], lang: "en" | "ar", facts = all) =>
      said({ ...policyDoc(page, facts, lang, notice), blocks: policyDoc(page, facts, lang, notice).blocks.slice(0, 1) })
    expect(first("terms", "en")).toBe("This server's policies change on 1 March 2027.\n We keep [logs](/x) longer.")
    expect(first("rules", "ar")).toContain("1 مارس 2027")
    expect(first("rules", "ar")).toContain(notice.ar)
    // Also over the link to the owner's own page.
    expect(first("privacy", "en", { ...all, privacyUrl: "https://example.com/p" })).toContain("1 March 2027")
    expect(policyDoc("support", all, "en", notice)).toEqual(policyDoc("support", all, "en"))
  })

  it("lead to the owner's own page, from ours too", () => {
    const own = { ...all, privacyUrl: "https://example.com/our-privacy_(v2)" }
    for (const lang of LANGS) {
      expect(spans(policyDoc("privacy", own, lang)).flatMap((s) => s.href ?? [])).toEqual([own.privacyUrl])
      const links = spans(policyDoc("terms", own, lang)).flatMap((s) => s.href ?? [])
      expect(links).toContain(own.privacyUrl)
      expect(links).not.toContain("/privacy")
      expect(links).toContain("/rules")
    }
  })

  it("a name with signs in it stays a name", () => {
    const odd = { ...all, operator: "A|B [x](https://evil.example) **C**" }
    const doc = policyDoc("terms", odd, "en")
    expect(said(doc)).toContain(odd.operator)
    expect(spans(doc).some((s) => s.href === "https://evil.example")).toBe(false)
  })

  it("reads headings, lists, tables, bold words and links", () => {
    expect(parsePolicy("## Hi\n\nOne **two**\n[three](/terms)\n\n- a\n- b\n\n| x | y |\n| 1 | 2 |")).toEqual([
      { type: "heading", text: "Hi" },
      {
        type: "text",
        line: [{ text: "One " }, { text: "two", bold: true }, { text: " " }, { text: "three", href: "/terms" }],
      },
      { type: "list", items: [[{ text: "a" }], [{ text: "b" }]] },
      { type: "table", head: ["x", "y"], rows: [[[{ text: "1" }], [{ text: "2" }]]] },
    ])
  })
})
