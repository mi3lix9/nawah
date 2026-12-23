import { contentSummary, type Message, type PushNotice } from "@nawah/contracts"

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

/** What a message says in a notification. A page shows its title, never its source. */
export const messageText = (m: Message): string => {
  const text =
    m.kind === "bot-html"
      ? (m.ref ?? "")
      : m.content !== null
        ? contentSummary(m.content, m.body)
        : m.body === "" && m.story?.reaction
          ? `Reacted ${m.story.reaction} to your story`
          : m.body
  return text.trim() === "" ? "New message" : text
}

type Facts = Omit<PushNotice, "v" | "hidden">

/** Cuts the texts to size and counts the unread, or, when the person hides the text, says only that something came. */
export const makeNotice = (facts: Facts, hideText: boolean): PushNotice => {
  const unread = Math.min(Math.max(1, facts.unread), MAX_UNREAD)
  const count = unread > 1 ? ` (${unread})` : ""
  const [title, body] = hideText
    ? ["Nawah", facts.reason === "approval" ? "A Bot needs your approval" : "New message"]
    : [oneLine(facts.title, MAX_TITLE), oneLine(facts.body, MAX_TEXT)]
  return { ...facts, v: 1, hidden: hideText, unread, title: `${title}${count}`, body }
}

/** Why it came through a mute, for where the server's words are shown as they are; null when it needs no saying. */
export const whyLine = (n: Pick<PushNotice, "muted" | "reason" | "hidden">): string | null => {
  if (!n.muted || n.hidden) return null
  switch (n.reason) {
    case "mention":
      return "Muted, but you were mentioned"
    case "reply":
      return "Muted, but it's a reply to you"
    case "about-me":
      return "Muted, but it's about you"
    case "words":
      return "Muted, but you asked for this"
    default:
      return null
  }
}
