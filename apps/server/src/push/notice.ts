import { contentSummary, type Message, type PushLanguage, type PushNotice } from "@nawah/contracts"

export const MAX_TITLE = 100
export const MAX_TEXT = 240
export const MAX_UNREAD = 99

/** One line of at most `max` characters, never cutting one in half. */
export const oneLine = (text: string, max: number): string => {
  // Only the start matters: a page of text isn't split into characters.
  const chars = [
    ...text
      .slice(0, max * 8)
      .replace(/\s+/g, " ")
      .trim(),
  ]
  return chars.length <= max ? chars.join("") : `${chars.slice(0, max - 1).join("")}…`
}

/** The server's own words. A browser gets them in English: its service worker translates (public/push-sw.web.js). */
const WORDS = {
  en: {
    message: "New message",
    approval: "A Bot needs your approval",
    mention: "Muted, but you were mentioned",
    reply: "Muted, but it's a reply to you",
    aboutMe: "Muted, but it's about you",
    words: "Muted, but you asked for this",
  },
  ar: {
    message: "رسالة جديدة",
    approval: "بوت ينتظر موافقتك",
    mention: "مكتومة، لكن ذُكرت فيها",
    reply: "مكتومة، لكنه رد عليك",
    aboutMe: "مكتومة، لكن الكلام عنك",
    words: "مكتومة، لكنك طلبت هذا",
  },
} as const satisfies Record<PushLanguage, Record<string, string>>

/** All a relay ever says: that something came. */
export const relayWords = (language: PushLanguage) => ({ title: "Nawah", body: WORDS[language].message })

/** What a message says in a notification. A page shows its title, never its source. */
export const messageText = (m: Message, language: PushLanguage = "en"): string => {
  const text =
    m.kind === "bot-html"
      ? (m.ref ?? "")
      : m.content !== null
        ? contentSummary(m.content, m.body)
        : m.body === "" && m.story?.reaction
          ? `Reacted ${m.story.reaction} to your story`
          : m.body
  return text.trim() === "" ? WORDS[language].message : text
}

type Facts = Omit<PushNotice, "v" | "hidden">

/** Cuts the texts to size and counts the unread, or, when the person hides the text, says only that something came. */
export const makeNotice = (facts: Facts, hideText: boolean, language: PushLanguage = "en"): PushNotice => {
  const unread = Math.min(Math.max(1, facts.unread), MAX_UNREAD)
  const count = unread > 1 ? ` (${unread})` : ""
  const [title, body] = hideText
    ? ["Nawah", WORDS[language][facts.reason === "approval" ? "approval" : "message"]]
    : [oneLine(facts.title, MAX_TITLE), oneLine(facts.body, MAX_TEXT)]
  return { ...facts, v: 1, hidden: hideText, unread, title: `${title}${count}`, body }
}

/** Why it came through a mute, for where the server's words are shown as they are; null when it needs no saying. */
export const whyLine = (
  n: Pick<PushNotice, "muted" | "reason" | "hidden">,
  language: PushLanguage = "en",
): string | null => {
  if (!n.muted || n.hidden) return null
  switch (n.reason) {
    case "mention":
      return WORDS[language].mention
    case "reply":
      return WORDS[language].reply
    case "about-me":
      return WORDS[language].aboutMe
    case "words":
      return WORDS[language].words
    default:
      return null
  }
}
