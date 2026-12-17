// Locale, direction and message lookup with no DOM: shared by the web, @nawah/client and the phone app.
// One locale per app run: the web reloads and the phone restarts when it changes, so a module value is enough.

export type Locale = "en" | "ar"
export type LocalePref = Locale | "system"
export const LOCALES: ReadonlyArray<Locale> = ["en", "ar"]

/** A message with plural forms. English needs one/other; Arabic all six (zero, one, two, few, many, other). */
export type Plural = Readonly<Partial<Record<Intl.LDMLPluralRule, string>> & { other: string }>
export type Catalog = Readonly<Record<string, string | Plural>>
/** The Arabic catalog: the same keys as the English one. */
export type Translation<C extends Catalog> = { readonly [K in keyof C]: C[K] extends string ? string : Plural }

let current: Locale = "en"
export const locale = (): Locale => current
export const setLocale = (l: Locale) => {
  current = l
}

/** The saved choice, else the first system language we have, else English. */
export const resolveLocale = (pref: string | null | undefined, system: ReadonlyArray<string>): Locale => {
  if (pref === "en" || pref === "ar") return pref
  for (const tag of system) {
    const lang = tag.toLowerCase().split(/[-_]/)[0]
    if (lang === "ar" || lang === "en") return lang
  }
  return "en"
}

export const dirOf = (l: Locale): "rtl" | "ltr" => (l === "ar" ? "rtl" : "ltr")
/** The tag for Intl and toLocale*: Arabic keeps Latin digits (1, 2, 3), as most Arabic chat apps do. */
export const intlTag = (l: Locale = current) => (l === "ar" ? "ar-u-nu-latn" : "en-US")
export const formatNumber = (n: number) => n.toLocaleString(intlTag())

const fill = (s: string, vars?: Readonly<Record<string, string | number>>) =>
  vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s

/** CLDR cardinal rules for whole numbers, written out: Hermes (Android) has no Intl.PluralRules. */
export const pluralOf = (l: Locale, n: number): Intl.LDMLPluralRule => {
  if (!Number.isInteger(n)) return "other"
  if (l === "en") return n === 1 ? "one" : "other"
  const m = n % 100
  return n === 0 ? "zero" : n === 1 ? "one" : n === 2 ? "two" : m >= 3 && m <= 10 ? "few" : m >= 11 ? "many" : "other"
}

export type Vars = Readonly<Record<string, string | number>>

/** `t(key, vars)` in the current locale. A plural message picks its form from `vars.count`. */
export const makeT =
  <C extends Catalog>(en: C, ar: Translation<C>) =>
  (key: keyof C & string, vars?: Vars): string => {
    const msg = (current === "ar" ? ar : en)[key] ?? en[key]!
    if (typeof msg === "string") return fill(msg, vars)
    const count = Number(vars?.["count"] ?? 0)
    const form = msg[pluralOf(current, count)] ?? msg.other
    return fill(form, { ...vars, count: formatNumber(count) })
  }

const holes = (s: string) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!))].sort().join(",")
const AR_FORMS: ReadonlyArray<Intl.LDMLPluralRule> = ["zero", "one", "two", "few", "many", "other"]

/** Keys whose translation is missing, lacks an Arabic plural form, or has other {placeholders}. Empty when sound. */
export const parityIssues = (en: Catalog, ar: Catalog): ReadonlyArray<string> => {
  const out: Array<string> = []
  for (const [k, e] of Object.entries(en)) {
    const a = ar[k]
    if (a === undefined) out.push(`${k}: missing`)
    else if (typeof e !== typeof a) out.push(`${k}: plural mismatch`)
    else if (typeof a === "string") {
      const eh = holes(e as string)
      if (eh !== holes(a)) out.push(`${k}: ${braces(eh)} ≠ ${braces(holes(a))}`)
    } else {
      const missing = AR_FORMS.filter((f) => !(f in a))
      if (missing.length) out.push(`${k}: missing ${missing.join(",")}`)
      const eh = holes((e as Plural).other)
      if (eh !== holes(a.other)) out.push(`${k}: ${braces(eh)} ≠ ${braces(holes(a.other))}`)
    }
  }
  return out
}
const braces = (list: string) =>
  list
    ? list
        .split(",")
        .map((h) => `{${h}}`)
        .join(",")
    : "∅"
