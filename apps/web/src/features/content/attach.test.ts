import { describe, expect, it } from "@effect/vitest"
import type { Attach, Picked } from "../../app/model.ts"
import { kindOfType } from "@nawah/client"
import { MAX_BODY } from "@nawah/contracts"
import { emptyAttach, parseLocation, payloadOf, pickAttach, releasedBy } from "./attach.ts"

const picked = (name: string, type: string, o: Partial<Picked> = {}): Picked => ({
  key: name,
  name,
  type,
  size: 1,
  url: `blob:${name}`,
  kind: kindOfType(type),
  width: null,
  height: null,
  durationMs: null,
  ...o,
})
const at = (o: Partial<Attach>): Attach => ({ ...emptyAttach("c1", "gallery"), ...o })

describe("parseLocation", () => {
  it("takes two numbers or a maps link", () => {
    expect(parseLocation("24.7136", "46.6753", "")).toEqual({ latitude: 24.7136, longitude: 46.6753 })
    expect(parseLocation("", "", "https://www.google.com/maps/@24.71,46.67,15z")).toEqual({
      latitude: 24.71,
      longitude: 46.67,
    })
    expect(parseLocation("", "", "https://maps.apple.com/?ll=-33.86,151.2&q=x")).toEqual({
      latitude: -33.86,
      longitude: 151.2,
    })
    expect(parseLocation("", "", "https://www.openstreetmap.org/?mlat=51.5&mlon=-0.12#map=16/51.5/-0.12")).toEqual({
      latitude: 51.5,
      longitude: -0.12,
    })
    expect(parseLocation("", "", "geo:10,20")).toEqual({ latitude: 10, longitude: 20 })
  })
  it("a link that isn't valid percent-encoding is no point, not a crash", () => {
    expect(parseLocation("", "", "100%")).toBeNull()
    expect(parseLocation("", "", "%E0%A4%A")).toBeNull()
  })
  it("refuses what isn't a point on Earth", () => {
    expect(parseLocation("91", "0", "")).toBeNull()
    expect(parseLocation("0", "181", "")).toBeNull()
    expect(parseLocation("abc", "1", "")).toBeNull()
    expect(parseLocation("", "", "https://example.com/no-coords")).toBeNull()
    expect(parseLocation("", "", "")).toBeNull()
  })
})

describe("payloadOf", () => {
  it("sends the selected photos as uploads with their size and length, and the caption", () => {
    const a = at({
      selected: [
        picked("a.jpg", "image/jpeg", { width: 800, height: 600 }),
        picked("b.mp4", "video/mp4", { durationMs: 4000 }),
      ],
      caption: "  trip ",
    })
    const p = payloadOf(a, null)!
    expect(p.body).toBe("trip")
    expect(p.content).toBeNull()
    expect(p.uploads.map((u) => u.meta)).toEqual([
      { name: "a.jpg", width: 800, height: 600 },
      { name: "b.mp4", durationMs: 4000 },
    ])
    expect(p.uploads.map((u) => u.preview)).toEqual(["blob:a.jpg", "blob:b.mp4"])
  })
  it("sends the File tab's picks as files and the Audio tab's as audio, whatever their type", () => {
    expect(payloadOf(at({ tab: "file", selected: [picked("a.png", "image/png")] }), null)!.uploads[0]!.meta.kind).toBe(
      "file",
    )
    expect(
      payloadOf(at({ tab: "audio", selected: [picked("s.mp3", "audio/mpeg")] }), null)!.uploads[0]!.meta.kind,
    ).toBe("audio")
  })
  it("sends nothing with nothing selected", () => {
    expect(payloadOf(at({}), null)).toBeNull()
  })
  it("makes a poll from the filled options, with ids", () => {
    const a = at({
      tab: "poll",
      poll: { question: " Lunch? ", options: ["Pizza", " ", "Sushi"], multiple: true, anonymous: false },
    })
    expect(payloadOf(a, null)!.content).toEqual({
      _tag: "poll",
      poll: {
        question: "Lunch?",
        options: [
          { id: "o1", text: "Pizza" },
          { id: "o3", text: "Sushi" },
        ],
        multiple: true,
        anonymous: false,
      },
    })
  })
  it("needs a question and two options", () => {
    expect(
      payloadOf(
        at({ tab: "poll", poll: { question: "", options: ["a", "b"], multiple: false, anonymous: true } }),
        null,
      ),
    ).toBeNull()
    expect(
      payloadOf(
        at({ tab: "poll", poll: { question: "q", options: ["a", ""], multiple: false, anonymous: true } }),
        null,
      ),
    ).toBeNull()
  })
  it("makes a to-do list from its filled items", () => {
    const a = at({ tab: "todo", todo: { title: "Trip", items: ["Tickets", "", "Hotel"], othersCanMark: true } })
    expect(payloadOf(a, null)!.content).toEqual({
      _tag: "todo",
      todo: {
        title: "Trip",
        items: [
          { id: "i1", text: "Tickets" },
          { id: "i3", text: "Hotel" },
        ],
        othersCanMark: true,
      },
    })
    expect(payloadOf(at({ tab: "todo", todo: { title: "Trip", items: [" "], othersCanMark: true } }), null)).toBeNull()
  })
  it("makes a location with its title, or nothing for a bad point", () => {
    const loc = { latitude: "24.7", longitude: "46.6", link: "", title: "Office", locating: false }
    expect(payloadOf(at({ tab: "location", location: loc }), null)!.content).toEqual({
      _tag: "location",
      location: { latitude: 24.7, longitude: 46.6, title: "Office", address: null },
    })
    expect(payloadOf(at({ tab: "location", location: { ...loc, latitude: "x" } }), null)).toBeNull()
  })
  it("makes a contact from a name and a phone or email, or the member picked", () => {
    const c = { query: "", name: "Sara", phone: "+966 5", email: "" }
    expect(payloadOf(at({ tab: "contact", contact: c }), null)!.content).toEqual({
      _tag: "contact",
      contact: { name: "Sara", phone: "+966 5", email: null, memberId: null },
    })
    expect(payloadOf(at({ tab: "contact", contact: { ...c, phone: "" } }), null)).toBeNull()
    expect(payloadOf(at({ tab: "contact" }), { id: "p_1", name: "Ali" })!.content).toEqual({
      _tag: "contact",
      contact: { name: "Ali", phone: null, email: null, memberId: "p_1" },
    })
  })
})

describe("pickAttach", () => {
  it("adds new picks to the pool and selects them, skipping ones already there, up to ten", () => {
    const a = pickAttach(at({}), [picked("a", "image/png"), picked("b", "image/png")])
    expect(a.selected.map((p) => p.key)).toEqual(["a", "b"])
    const again = pickAttach(a, [picked("a", "image/png"), picked("c", "image/png")])
    expect(again.pool.map((p) => p.key)).toEqual(["a", "b", "c"])
    expect(again.selected.map((p) => p.key)).toEqual(["a", "b", "c"])
    const many = pickAttach(
      at({}),
      Array.from({ length: 12 }, (_, i) => picked(`f${i}`, "image/png")),
    )
    expect(many.selected).toHaveLength(10)
  })
})

describe("caption limit", () => {
  it("sends nothing while the caption is over MAX_BODY, and sends it at the limit", () => {
    const selected = [picked("a.jpg", "image/jpeg")]
    expect(payloadOf(at({ selected, caption: "x".repeat(MAX_BODY + 1) }), null)).toBeNull()
    expect(payloadOf(at({ selected, caption: "x".repeat(MAX_BODY) }), null)?.body).toHaveLength(MAX_BODY)
  })
})

describe("releasedBy", () => {
  const held = (...keys: Array<string>) => keys.map((k) => picked(k, "image/jpeg"))
  const upload = (key: string) => ({ key, type: "image/jpeg", size: 1, meta: { name: key }, preview: `blob:${key}` })
  const ui = (attach: Attach | null, pending: Record<string, ReadonlyArray<string>> = {}) =>
    ({
      ui: {
        attach,
        pending: Object.fromEntries(Object.entries(pending).map(([id, ks]) => [id, { uploads: ks.map(upload) }])),
      },
    }) as never
  it("is what the old model held and the new one does not", () => {
    expect(releasedBy(ui(at({ pool: held("a", "b") })), ui(null)).map((x) => x.key)).toEqual(["a", "b"])
    expect(releasedBy(ui(at({ pool: held("a", "b") })), ui(at({ pool: held("b") }))).map((x) => x.key)).toEqual(["a"])
  })
  it("keeps what a pending message still holds, with its preview url", () => {
    const before = ui(at({ pool: held("a", "b") }))
    expect(releasedBy(before, ui(null, { c1: ["a"] })).map((x) => [x.key, x.url])).toEqual([["b", "blob:b"]])
    expect(releasedBy(ui(null, { c1: ["a"] }), ui(null))).toEqual([{ key: "a", url: "blob:a" }])
  })
})
