import { clientAr, clientEn } from "@nawah/client"
import { type Locale, makeT, resolveLocale } from "@nawah/ui/i18n"
import { mobileAr } from "./ar.ts"
import { mobileEn } from "./en.ts"

/** The phone app's own words and the ones shared with the web. */
export const allEn = { ...clientEn, ...mobileEn }
export const allAr = { ...clientAr, ...mobileAr }
export const t = makeT(allEn, allAr)

/**
 * The locale for this run, and whether the app must restart so the layout direction matches it.
 * React Native reads `forceRTL` only at launch, so a mismatch needs one reload. `triedRtl` is the direction a
 * previous reload already tried: if that reload did not take, don't try it again (no reload loop).
 */
export const startupLocale = (o: {
  readonly pref: string | null
  readonly systemTags: ReadonlyArray<string>
  readonly isRTL: boolean
  readonly triedRtl: boolean | null
}): { readonly locale: Locale; readonly rtl: boolean; readonly needsReload: boolean } => {
  const locale = resolveLocale(o.pref, o.systemTags)
  const rtl = locale === "ar"
  return { locale, rtl, needsReload: rtl !== o.isRTL && o.triedRtl !== rtl }
}
