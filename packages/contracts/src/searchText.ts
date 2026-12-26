// Tashkeel and the marks like it (Quranic ones too), and tatweel, which only stretches a word.
const MARKS = /[\u0610-\u061a\u0640\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e8\u06ea-\u06ed]/g
const FOLDED: Readonly<Record<string, string>> = { أ: "ا", إ: "ا", آ: "ا", ى: "ي", ة: "ه" }

/**
 * A text as message search compares it, never as it is shown: lower case, without tashkeel and tatweel, and with the
 * letters people write either way as one (أ إ آ as ا, ى as ي, ة as ه). Both what was typed and what was written go
 * through it. The server's twin is the SQL function `nawah_search_text` (migration 0055).
 */
export const searchText = (text: string): string =>
  text
    .toLowerCase()
    .replace(MARKS, "")
    .replace(/[أإآىة]/g, (letter) => FOLDED[letter]!)
