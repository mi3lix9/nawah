// Hermes (Android) has no Intl.PluralRules, which @nawah/ui/i18n needs at import. The app speaks only
// English and Arabic, so their CLDR cardinal rules are enough. Imported first by the root layout.
type Rule = Intl.LDMLPluralRule

const arabic = (n: number): Rule => {
  if (!Number.isInteger(n)) return "other"
  const m = n % 100
  return n === 0 ? "zero" : n === 1 ? "one" : n === 2 ? "two" : m >= 3 && m <= 10 ? "few" : m >= 11 ? "many" : "other"
}
const english = (n: number): Rule => (n === 1 ? "one" : "other")

export const pluralRule = (tag: string, n: number): Rule =>
  tag.toLowerCase().startsWith("ar") ? arabic(n) : english(n)

class PluralRules {
  readonly #tag: string
  constructor(locale?: string | ReadonlyArray<string>) {
    this.#tag = (Array.isArray(locale) ? locale[0] : locale) ?? "en"
  }
  select(n: number) {
    return pluralRule(this.#tag, n)
  }
  resolvedOptions() {
    const ar = this.#tag.toLowerCase().startsWith("ar")
    return {
      locale: ar ? "ar" : "en",
      pluralCategories: ar ? ["few", "many", "one", "two", "zero", "other"] : ["one", "other"],
    }
  }
}

if (typeof Intl.PluralRules !== "function") (Intl as { PluralRules: unknown }).PluralRules = PluralRules
