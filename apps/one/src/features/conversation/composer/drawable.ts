import type { EmojiSet } from "@nawah/client"

/** The newest emoji version phones widely have. Raise it as they catch up: Android 15 draws 18's as "NO GLYPH" boxes. */
const NEWEST = 15.1

/** Native: there is no cheap way to ask the font, so the newest emojis are left out. The web asks (drawable.web.ts). */
export const drawable = (set: EmojiSet): EmojiSet =>
  set.map((s) => ({ ...s, emojis: s.emojis.filter((e) => e.version <= NEWEST) }))
