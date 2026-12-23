// When an open conversation or thread tells the server "I read this". Pure, no DOM: the app says whether it is on
// screen. A read mark also silences the push notification, so one sent too early or not at all is noticed.
import type { Message } from "@nawah/contracts"

/** The Bot replies still being written, as one string: it changes when one starts or finishes, not as text arrives. */
export const streamingKey = (messages: ReadonlyArray<Message>): string =>
  messages.flatMap((m) => (m.streaming ? [m.id] : [])).join(" ")

/**
 * One visit's marks. Each call says how things are now and answers whether to send one:
 * - never while the app is hidden (a background tab reads nothing), but always once it is visible (again);
 * - when something is unread;
 * - when a reply I saw being written is finished: its placeholder was marked, the finished reply wasn't.
 */
export const makeReadMarker = () => {
  let writing: ReadonlySet<string> = new Set()
  let owed = true
  return (now: {
    readonly messages: ReadonlyArray<Message>
    readonly visible: boolean
    readonly unread: boolean
  }): boolean => {
    const finished = now.messages.some((m) => !m.streaming && writing.has(m.id))
    writing = new Set(now.messages.flatMap((m) => (m.streaming ? [m.id as string] : [])))
    if (!now.visible) {
      owed = true
      return false
    }
    const send = owed || finished || now.unread
    owed = false
    return send
  }
}
