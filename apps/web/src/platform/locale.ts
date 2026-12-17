import { dirOf, type Locale, setLocale } from "@nawah/ui"

/** Before mount: every view reads the locale, and the page's lang and dir follow it. */
export const applyLocale = (root: { lang: string; dir: string }, locale: Locale) => {
  setLocale(locale)
  root.lang = locale
  root.dir = dirOf(locale)
}
