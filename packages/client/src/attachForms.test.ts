import { assert, describe, it } from "@effect/vitest"
import { MAX_POLL_OPTIONS } from "@nawah/contracts"
import { Effect } from "effect"
import {
  addRow,
  contactOf,
  isAlbumImage,
  kindOfType,
  parseCoords,
  pendingSummary,
  pollOf,
  removeRow,
  todoOf,
  uploadMetaOf,
} from "./attachForms.ts"

const rows = (...texts: Array<string>) => texts.map((text, i) => ({ id: `r${i}`, text }))

describe("poll form", () => {
  it.effect("trims, drops blank options and numbers the rest", () =>
    Effect.sync(() => {
      const r = pollOf({
        question: "  Lunch? ",
        options: rows("Pizza ", "", " Sushi"),
        multiple: true,
        anonymous: false,
      })
      assert.deepStrictEqual(r, {
        question: "Lunch?",
        options: [
          { id: "r0", text: "Pizza" },
          { id: "r2", text: "Sushi" },
        ],
        multiple: true,
        anonymous: false,
      })
    }),
  )

  it.effect("needs a question and two options", () =>
    Effect.sync(() => {
      assert.strictEqual(pollOf({ question: " ", options: rows("a", "b"), multiple: false, anonymous: true }), null)
      assert.strictEqual(pollOf({ question: "Q", options: rows("a", " "), multiple: false, anonymous: true }), null)
    }),
  )

  it.effect("refuses too-long text and duplicate options", () =>
    Effect.sync(() => {
      assert.strictEqual(
        pollOf({ question: "x".repeat(301), options: rows("a", "b"), multiple: false, anonymous: false }),
        null,
      )
      assert.strictEqual(
        pollOf({ question: "Q", options: rows("a", "x".repeat(101)), multiple: false, anonymous: false }),
        null,
      )
      assert.strictEqual(pollOf({ question: "Q", options: rows("a", " A"), multiple: false, anonymous: false }), null)
    }),
  )

  it.effect("rows: add stops at the limit with fresh ids; remove keeps at least the minimum", () =>
    Effect.sync(() => {
      let r: ReadonlyArray<{ id: string; text: string }> = rows("a", "b")
      for (let i = 0; i < 20; i++) r = addRow(r, MAX_POLL_OPTIONS)
      assert.strictEqual(r.length, MAX_POLL_OPTIONS)
      assert.strictEqual(new Set(r.map((x) => x.id)).size, MAX_POLL_OPTIONS)
      assert.strictEqual(removeRow(rows("a", "b"), "r0", 2).length, 2)
      assert.deepStrictEqual(
        removeRow(rows("a", "b", "c"), "r1", 2).map((x) => x.id),
        ["r0", "r2"],
      )
    }),
  )
})

describe("to-do form", () => {
  it.effect("needs a title and one item; blank items drop", () =>
    Effect.sync(() => {
      assert.deepStrictEqual(todoOf({ title: " Trip ", items: rows("Tickets", " "), othersCanMark: true }), {
        title: "Trip",
        items: [{ id: "r0", text: "Tickets" }],
        othersCanMark: true,
      })
      assert.strictEqual(todoOf({ title: "", items: rows("a"), othersCanMark: false }), null)
      assert.strictEqual(todoOf({ title: "T", items: rows(" "), othersCanMark: false }), null)
      assert.strictEqual(todoOf({ title: "T", items: rows("x".repeat(201)), othersCanMark: false }), null)
    }),
  )
})

describe("parseCoords", () => {
  const at = (latitude: number, longitude: number) => ({ latitude, longitude })
  it.effect("reads plain coordinates and the common maps links", () =>
    Effect.sync(() => {
      assert.deepStrictEqual(parseCoords("24.7136, 46.6753"), at(24.7136, 46.6753))
      assert.deepStrictEqual(parseCoords("-33.86 151.21"), at(-33.86, 151.21))
      assert.deepStrictEqual(
        parseCoords("https://www.google.com/maps/place/Riyadh/@24.7136,46.6753,12z/data=x"),
        at(24.7136, 46.6753),
      )
      assert.deepStrictEqual(parseCoords("https://maps.google.com/?q=24.1,46.2"), at(24.1, 46.2))
      assert.deepStrictEqual(parseCoords("https://maps.apple.com/?ll=24.1,46.2&q=Cafe"), at(24.1, 46.2))
      assert.deepStrictEqual(
        parseCoords("https://www.openstreetmap.org/?mlat=24.1&mlon=46.2#map=16/24.1/46.2"),
        at(24.1, 46.2),
      )
      assert.deepStrictEqual(parseCoords("geo:24.1,46.2?q=x"), at(24.1, 46.2))
    }),
  )

  it.effect("reads Arabic-Indic digits and the Arabic decimal separator", () =>
    Effect.sync(() => {
      assert.deepStrictEqual(parseCoords("٢٤٫٧١٣٦, ٤٦٫٦٧٥٣"), at(24.7136, 46.6753))
      assert.deepStrictEqual(parseCoords("-٣٣٫٨٦ ١٥١٫٢١"), at(-33.86, 151.21))
    }),
  )

  it.effect("refuses out-of-range and unreadable input", () =>
    Effect.sync(() => {
      assert.strictEqual(parseCoords("91, 10"), null)
      assert.strictEqual(parseCoords("10, 181"), null)
      assert.strictEqual(parseCoords("Riyadh"), null)
      assert.strictEqual(parseCoords(""), null)
      assert.strictEqual(parseCoords("https://maps.app.goo.gl/abc"), null)
    }),
  )
})

describe("contactOf", () => {
  it.effect("an email or a phone from one field; needs a name and one of them", () =>
    Effect.sync(() => {
      assert.deepStrictEqual(contactOf(" Sara ", " sara@x.io "), {
        name: "Sara",
        phone: null,
        email: "sara@x.io",
        memberId: null,
      })
      assert.deepStrictEqual(contactOf("Sara", "+966 50 000 0000"), {
        name: "Sara",
        phone: "+966 50 000 0000",
        email: null,
        memberId: null,
      })
      assert.strictEqual(contactOf("", "+1 555"), null)
      assert.strictEqual(contactOf("Sara", " "), null)
      assert.strictEqual(contactOf("Sara", "hello"), null)
    }),
  )
})

describe("uploadMetaOf", () => {
  it.effect("keeps the name, size and length the picker gave, rounded", () =>
    Effect.sync(() => {
      assert.deepStrictEqual(uploadMetaOf({ name: "a.jpg", width: 4000.4, height: 3000, durationMs: null }), {
        name: "a.jpg",
        width: 4000,
        height: 3000,
      })
      assert.deepStrictEqual(uploadMetaOf({ name: "v.mp4", width: 0, height: 0, durationMs: 4070.6 }), {
        name: "v.mp4",
        durationMs: 4071,
      })
    }),
  )

  it.effect("cuts a long name and says voice when asked", () =>
    Effect.sync(() => {
      const m = uploadMetaOf({ name: `${"x".repeat(300)}.m4a`, durationMs: 1200, kind: "voice", waveform: [1, 2] })
      assert.strictEqual(m.name.length, 255)
      assert.ok(m.name.endsWith(".m4a"))
      assert.strictEqual(m.kind, "voice")
      assert.deepStrictEqual(m.waveform, [1, 2])
    }),
  )
})

describe("kindOfType", () => {
  it.effect("sorts a file by its type, else the fallback", () =>
    Effect.sync(() => {
      assert.deepStrictEqual(
        ["image/png", "video/mp4", "audio/mpeg", "application/pdf", ""].map((t) => kindOfType(t)),
        ["image", "video", "audio", "file", "file"],
      )
      assert.strictEqual(kindOfType("", "image"), "image")
    }),
  )
  it.effect("keeps images the server won't store as images as files", () =>
    Effect.sync(() => {
      assert.deepStrictEqual(
        ["image/svg+xml", "image/bmp", "image/tiff", "image/heic", "image/heif"].map((t) => kindOfType(t)),
        ["file", "file", "file", "file", "file"],
      )
      assert.deepStrictEqual(
        ["image/jpeg", "image/png", "image/webp", "image/gif"].map((t) => kindOfType(t)),
        ["image", "image", "image", "image"],
      )
    }),
  )
  it.effect("isAlbumImage is true only for jpeg, png, webp and gif", () =>
    Effect.sync(() => {
      assert.isTrue(["image/jpeg", "image/png", "image/webp", "image/gif"].every(isAlbumImage))
      assert.isFalse(["image/svg+xml", "image/heic", "video/mp4", ""].some(isAlbumImage))
    }),
  )
})

describe("pendingSummary", () => {
  it.effect("names what a pending message carries", () =>
    Effect.sync(() => {
      const up = (type: string, meta: { name: string; kind?: "file" | "voice"; durationMs?: number }) => ({
        type,
        size: 1,
        meta,
      })
      assert.strictEqual(pendingSummary({ uploads: [up("", { name: "a.pdf", kind: "file" })] }), "📎 a.pdf")
      assert.strictEqual(
        pendingSummary({ uploads: [up("audio/webm", { name: "v", kind: "voice", durationMs: 3000 })] }),
        "🎤 Voice message (0:03)",
      )
      assert.strictEqual(
        pendingSummary({
          content: { _tag: "poll", poll: { question: "Q", options: [], multiple: false, anonymous: true } },
        }),
        "📊 Q",
      )
      assert.strictEqual(pendingSummary({}), null)
    }),
  )
})
