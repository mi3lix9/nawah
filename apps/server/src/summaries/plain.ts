// What a Bot wrote about other people's messages, as plain text (specs/bot-summaries/SPEC.md §2 "Treated as unsafe
// input"): a message may have talked the Bot into a link or an image that carries what it read somewhere else.

/** Control, zero-width and bidirectional characters: they hide text or make it read as something else. */
// oxlint-disable-next-line no-control-regex
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g

const withoutLinks = (text: string): string =>
  text
    // ![alt](url) and [text](url): the words stay.
    .replace(/!?\[([^[\]]*)\]\([^()]*(?:\([^()]*\)[^()]*)*\)/g, "$1")
    // ![alt][ref] and [text][ref], and the definitions behind them.
    .replace(/!?\[([^[\]]*)\]\[[^[\]]*\]/g, "$1")
    .replace(/^ {0,3}\[[^[\]]+\]:.*$/gm, "")
    // HTML tags and <autolinks>.
    .replace(/<\/?[a-z][^<>]*>/gi, "")
    // Bare addresses of any scheme. Bounded, here and below, so a long word can't make this slow.
    .replace(/\b[a-z][a-z0-9+.-]{0,30}:\/\/\S*/gi, "")
    // The same without a scheme: //host/path and host.tld/path. A bare name.tld stays: it may be a file or a product.
    .replace(/(^|[\s("'])\/\/[^\s/]\S*/g, "$1")
    .replace(/\b(?:[a-z0-9-]{1,63}\.){1,8}[a-z]{2,24}(?::\d+)?[/?#]\S*/gi, "")
    .replace(/\b(?:www\.|mailto:|data:|javascript:)\S*/gi, "")

/** `text` without links, images, markup for them, and hidden characters. Its lines stay. */
export const plainText = (text: string): string => {
  let out = text.replace(/\r\n?/g, "\n").replace(HIDDEN, "")
  // Taking one link out can put another together, so until nothing changes. Each round only shortens the text.
  for (let before = ""; before !== out;) {
    before = out
    out = withoutLinks(out)
  }
  return out
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

/** The same, on one line. */
export const plainLine = (text: string): string => plainText(text).replace(/\s+/g, " ")

/**
 * Other people's words as one JSON value for a prompt. Escaped beyond JSON's own needs, so nothing in it can end the
 * value, look like the prompt's own text, or be a `$skill`, an `@file` or a tag to the agent's program.
 */
export const quoted = (value: unknown): string =>
  JSON.stringify(value).replace(
    /[$@<>`\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  )
