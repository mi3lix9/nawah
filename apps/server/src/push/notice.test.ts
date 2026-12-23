import type { PushNotice } from "@nawah/contracts"
import { expect, it } from "vitest"
import { MAX_PLAINTEXT } from "./crypto.ts"
import { makeNotice, oneLine, whyLine } from "./notice.ts"

const facts = {
  tag: "c_1",
  title: "Product team · general",
  body: "Lina:\n\n  the   demo moved",
  reason: "message",
  muted: false,
  unread: 1,
  conversationId: "c_1",
  threadRootId: null,
  messageId: "m_1",
  approvalId: null,
} as unknown as Omit<PushNotice, "v" | "hidden">

it("shows one line, cut between characters, with the unread count after the title", () => {
  expect(makeNotice(facts, false)).toMatchObject({
    title: "Product team · general",
    body: "Lina: the demo moved",
    hidden: false,
  })
  expect(makeNotice({ ...facts, unread: 4 }, false).title).toBe("Product team · general (4)")
  expect(makeNotice({ ...facts, unread: 500 }, false).unread).toBe(99)
  expect(oneLine("👍".repeat(10), 3)).toBe("👍👍…")
})

it("hiding the text names nobody and says nothing", () => {
  const hidden = makeNotice({ ...facts, unread: 2, muted: true, reason: "about-me" }, true)
  expect(hidden).toMatchObject({ title: "Nawah (2)", body: "New message", hidden: true })
  expect(JSON.stringify(hidden)).not.toMatch(/Lina|demo|Product/)
  expect(whyLine(hidden)).toBeNull()
  expect(makeNotice({ ...facts, reason: "approval" }, true).body).toBe("A Bot needs your approval")
})

it("says why it came through a mute, and only then", () => {
  expect(whyLine({ reason: "about-me", muted: true, hidden: false })).toBe("Muted, but it's about you")
  expect(whyLine({ reason: "mention", muted: false, hidden: false })).toBeNull()
})

it("the longest notice fits one web push", () => {
  const id = "x".repeat(40)
  const long = { ...facts, title: "👍".repeat(500), body: "👍".repeat(5000), tag: id, messageId: id, threadRootId: id }
  expect(new TextEncoder().encode(JSON.stringify(makeNotice(long as never, false))).length).toBeLessThan(MAX_PLAINTEXT)
})
