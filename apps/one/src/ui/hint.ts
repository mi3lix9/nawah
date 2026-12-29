import { dirOf, locale } from "@nawah/ui/i18n"

/** What stands in an empty field. Android puts it on the side of its first letter: in Arabic "name@example.com" stood across
 *  the field from the caret, so there it begins with a mark that is Arabic to it. */
export const hintOf = (text: string | undefined): string | undefined =>
  process.env.ONE_PLATFORM === "android" && text && dirOf(locale()) === "rtl" ? `\u200f${text}` : text
