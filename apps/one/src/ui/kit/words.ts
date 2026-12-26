// The kit page's sample words, English and Arabic.
import { dirOf, locale } from "@nawah/ui/i18n"

/** `tr("English", "العربية")`: a gallery needs no catalog. */
export const tr = (en: string, ar: string) => (dirOf(locale()) === "rtl" ? ar : en)
