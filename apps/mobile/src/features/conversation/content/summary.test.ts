import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import type { Pending, Picked } from "../logic.ts"
import { pendingSummary } from "./summary.ts"

const base: Pending = {
  clientId: "c1",
  conversationId: "x",
  body: "",
  threadRootId: null,
  alsoSentToRoom: false,
  failed: false,
  at: 0,
}
const file = (name: string, mime: string, extra: Partial<Picked> = {}): Picked => ({
  key: name,
  uri: `file:///${name}`,
  name,
  mime,
  ...extra,
})

describe("pendingSummary", () => {
  it.effect("names what is uploading by kind", () =>
    Effect.sync(() => {
      const of = (files: ReadonlyArray<Picked>) => pendingSummary({ ...base, files })
      assert.strictEqual(of([file("a.jpg", "image/jpeg")]), "📷 Photo")
      assert.strictEqual(of([file("a.jpg", "image/jpeg"), file("b.png", "image/png")]), "📷 2 photos")
      assert.strictEqual(of([file("a.mp4", "video/mp4"), file("b.mp4", "video/mp4")]), "🎬 2 videos")
      assert.strictEqual(of([file("a.jpg", "image/jpeg"), file("b.mp4", "video/mp4")]), "📷 2 photos and videos")
      assert.strictEqual(of([file("r.pdf", "application/pdf")]), "📎 r.pdf")
      assert.strictEqual(of([file("r.pdf", "application/pdf"), file("s.zip", "application/zip")]), "📎 2 files")
      assert.strictEqual(of([file("v.m4a", "audio/mp4", { kind: "voice" })]), "🎤 Voice message")
    }),
  )

  it.effect("names a form's content, and nothing for plain text", () =>
    Effect.sync(() => {
      const poll = { question: "Lunch?", options: [], multiple: false, anonymous: true }
      assert.strictEqual(pendingSummary({ ...base, content: { _tag: "poll", poll } }), "📊 Lunch?")
      const location = { latitude: 1, longitude: 2, title: null, address: null }
      assert.strictEqual(pendingSummary({ ...base, content: { _tag: "location", location } }), "📍 Location")
      assert.strictEqual(pendingSummary(base), "")
    }),
  )
})
