// Steps are written with the English labels. In Arabic the same button is found by what the app's catalogs say for it.
import { uiAr, uiEn } from "@nawah/ui/messages"
import { allAr, allEn } from "../../src/i18n.ts"

type Said = string | Readonly<Record<string, string>>
const en: Record<string, Said> = { ...uiEn, ...allEn }
const ar: Record<string, Said> = { ...uiAr, ...allAr }

const forms = (m: Said) => (typeof m === "string" ? [m] : Object.values(m))
const escape = (s: string) => s.replace(/[.*+?^$()|[\]\\]/g, "\\$&")
const pattern = (m: string, end: string) =>
  new RegExp(
    `^${m
      .split(/\{\w+\}/)
      .map(escape)
      .join("(.+?)")}${end}`,
  )
const holes = (m: string) => [...m.matchAll(/\{(\w+)\}/g)].map((x) => x[1]!)

/** Every way `label` may read in Arabic, the likeliest first; the label itself last (names aren't translated). */
export const inArabic = (label: string): ReadonlyArray<string> => {
  // "My bubbles: Another color" is two messages.
  const [first, second] = label.split(": ", 2)
  if (second) {
    const both = inArabic(first!).flatMap((a) => inArabic(second).map((b) => `${a}: ${b}`))
    if (both.length > 1) return [...both, ...whole(label)]
  }
  return whole(label)
}

const whole = (label: string): ReadonlyArray<string> => {
  const exact: Array<string> = []
  const filled: Array<string> = []
  const starts: Array<string> = []
  for (const [key, said] of Object.entries(en))
    for (const m of forms(said)) {
      const to = ar[key] === undefined ? [] : forms(ar[key]!)
      if (m === label) exact.push(...to)
      else if (m.startsWith(label)) starts.push(...to.map((x) => x.split("{")[0]!).filter((x) => x.length > 1))
      else if (m.includes("{") && m.replace(/\{\w+\}/g, "").trim().length > 2) {
        const got = pattern(m, "$").exec(label)
        if (got) {
          const values = Object.fromEntries(holes(m).map((h, i) => [h, got[i + 1]!]))
          filled.push(...to.map((x) => x.replace(/\{(\w+)\}/g, (_, h: string) => values[h] ?? "")))
        }
      }
    }
  return [...new Set([...exact, ...filled, ...starts, label])]
}
