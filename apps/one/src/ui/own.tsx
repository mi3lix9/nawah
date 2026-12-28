import { dirOf, locale } from "@nawah/ui/i18n"
import type { ReactNode } from "react"

const ARABIC = /[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufefc]/
const LATIN = /[A-Za-z\u00c0-\u024f]/

/** Wholly in the other script than the page's. */
export const foreign = (text: string, rtl: boolean) =>
  rtl ? LATIN.test(text) && !ARABIC.test(text) : ARABIC.test(text) && !LATIN.test(text)

/**
 * Words that may be somebody's own (a name, a status, a title), in one line of the app's: "Team v2." in an Arabic page
 * keeps its full stop at its end. The slots of the shared parts put theirs through this. A sentence of the app's that only
 * begins with a name stays as the page is, so it isn't `dir="auto"` for everything.
 */
export const own = (x: ReactNode): ReactNode =>
  typeof x === "string" && foreign(x, dirOf(locale()) === "rtl") ? <bdi>{x}</bdi> : x
