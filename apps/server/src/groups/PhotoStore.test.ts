import { it } from "@effect/vitest"
import { Effect } from "effect"
import { describe, expect } from "vitest"
import { photoType, PhotoStore } from "./PhotoStore.ts"

const bytes = (...b: Array<number>) => Uint8Array.from(b)
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0)
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
const RIFF = [0x52, 0x49, 0x46, 0x46]
const WEBP = [0x57, 0x45, 0x42, 0x50]
const webp = bytes(...RIFF, 1, 0, 0, 0, ...WEBP)

describe("photoType", () => {
  it("names the three accepted types by their first bytes", () => {
    expect(photoType(JPEG)).toBe("image/jpeg")
    expect(photoType(PNG)).toBe("image/png")
    expect(photoType(webp)).toBe("image/webp")
  })

  it("refuses empty, wrong and truncated bytes", () => {
    expect(photoType(bytes())).toBeNull()
    expect(photoType(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull()
    expect(photoType(bytes(0xff, 0xd8))).toBeNull() // JPEG cut before its third byte
    expect(photoType(PNG.slice(0, 7))).toBeNull()
    expect(photoType(bytes(...RIFF))).toBeNull() // RIFF with no "WEBP"
    expect(photoType(bytes(...RIFF, 1, 0, 0, 0, 0x57, 0x45, 0x42))).toBeNull() // "WEB" only
    expect(photoType(bytes(...RIFF, 1, 0, 0, 0, 0x57, 0x41, 0x56, 0x45))).toBeNull() // RIFF "WAVE"
  })
})

describe("PhotoStore", () => {
  it.effect("the in-memory store puts, gets and deletes", () =>
    Effect.gen(function* () {
      const store = yield* PhotoStore
      expect(store.enabled).toBe(true)
      expect(yield* store.get("g1")).toBeNull()
      yield* store.put("g1", JPEG)
      expect(yield* store.get("g1")).toEqual(JPEG)
      expect(yield* store.get("g2")).toBeNull()
      yield* store.remove("g1")
      expect(yield* store.get("g1")).toBeNull()
    }).pipe(Effect.provide(PhotoStore.layerMemory)),
  )

  it.effect("each in-memory layer starts empty", () =>
    Effect.gen(function* () {
      const store = yield* PhotoStore
      expect(yield* store.get("g1")).toBeNull()
    }).pipe(Effect.provide(PhotoStore.layerMemory)),
  )

  it.effect("without a bucket the store is disabled, reads nothing and refuses a write", () =>
    Effect.gen(function* () {
      const store = yield* PhotoStore
      expect(store.enabled).toBe(false)
      expect(yield* store.get("g1")).toBeNull()
      yield* store.remove("g1")
      expect(yield* Effect.exit(store.put("g1", JPEG)).pipe(Effect.map((e) => e._tag))).toBe("Failure")
    }).pipe(Effect.provide(PhotoStore.layerNone)),
  )
})
