import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { mimeOf, voiceLevel } from "./logic.ts"

describe("voiceLevel", () => {
  it.effect("maps metering dB to 0–1, silence and missing to 0", () =>
    Effect.sync(() => {
      assert.strictEqual(voiceLevel(0), 1)
      assert.strictEqual(voiceLevel(-60), 0)
      assert.strictEqual(voiceLevel(-160), 0)
      assert.strictEqual(voiceLevel(undefined), 0)
      assert.strictEqual(voiceLevel(-30), 0.5)
    }),
  )
})

describe("mimeOf", () => {
  it.effect("from the extension, else from what the gallery says it is", () =>
    Effect.sync(() => {
      assert.strictEqual(mimeOf("IMG_1.JPG", "photo"), "image/jpeg")
      assert.strictEqual(mimeOf("a.heic", "photo"), "image/heic")
      assert.strictEqual(mimeOf("clip.mp4", "video"), "video/mp4")
      assert.strictEqual(mimeOf("x.webm", "video"), "video/webm")
      assert.strictEqual(mimeOf("rec.m4a", "audio"), "audio/mp4")
      assert.strictEqual(mimeOf("noext", "photo"), "image/jpeg")
      assert.strictEqual(mimeOf("noext", "video"), "video/mp4")
      assert.strictEqual(mimeOf("report.pdf", "unknown"), "application/pdf")
      assert.strictEqual(mimeOf("blob", "unknown"), "application/octet-stream")
    }),
  )
})
