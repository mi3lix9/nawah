import type { Content, LocalId as LocalIdSchema, MediaId } from "@nawah/contracts"
import { assert, describe, it } from "@effect/vitest"
import { attachInitial, attachReduce } from "./attach.ts"
import {
  albumLayout,
  canClose,
  canMark,
  canVote,
  contentSummary,
  formatBytes,
  formatDuration,
  locationUrl,
  nextVotes,
  pollLeader,
  pollPercents,
  checklistProgress,
  waveformFromSamples,
  type PollContent,
  type TodoContent,
} from "./content.ts"

type LocalId = typeof LocalIdSchema.Type
const lid = (s: string) => s as LocalId
const media = (kind: "image" | "video" | "audio" | "voice" | "file", name = "x", durationMs: number | null = null) => ({
  id: "md_00000000-0000-0000-0000-000000000000" as MediaId,
  kind,
  contentType: "x/y",
  name,
  size: 1,
  width: null,
  height: null,
  durationMs,
  waveform: null,
})
const album = (...kinds: Array<Parameters<typeof media>[0]>): Content => ({
  _tag: "media",
  items: kinds.map((k) => media(k)),
})

describe("contentSummary", () => {
  it("uses the SPEC strings", () => {
    assert.strictEqual(contentSummary(album("image"), ""), "📷 Photo")
    assert.strictEqual(contentSummary(album("image", "image", "image"), ""), "📷 3 photos")
    assert.strictEqual(contentSummary(album("video"), ""), "🎬 Video")
    assert.strictEqual(contentSummary(album("video", "video"), ""), "🎬 2 videos")
    assert.strictEqual(contentSummary(album("image", "video"), ""), "📷 2 items")
    assert.strictEqual(contentSummary(album("audio", "audio"), ""), "🎵 2 audio files")
    assert.strictEqual(contentSummary({ _tag: "media", items: [media("file", "report.pdf")] }, ""), "📎 report.pdf")
    assert.strictEqual(contentSummary(album("file", "file"), ""), "📎 2 files")
    assert.strictEqual(
      contentSummary({ _tag: "media", items: [media("voice", "v", 12_000)] }, ""),
      "🎤 Voice message (0:12)",
    )
    assert.strictEqual(contentSummary({ _tag: "media", items: [media("voice")] }, ""), "🎤 Voice message")
    assert.strictEqual(contentSummary({ _tag: "media", items: [media("audio", "song.mp3")] }, ""), "🎵 song.mp3")
    const loc = { latitude: 1, longitude: 2, title: null, address: null }
    assert.strictEqual(contentSummary({ _tag: "location", location: loc }, ""), "📍 Location")
    const contact = { name: "Sara", phone: null, email: null, memberId: null }
    assert.strictEqual(contentSummary({ _tag: "contact", contact }, ""), "👤 Sara")
    assert.strictEqual(contentSummary(poll(["a"], []), ""), "📊 Lunch?")
    assert.strictEqual(contentSummary(todo([], []), ""), "☑️ Trip")
  })

  it("puts the caption after the summary", () => {
    assert.strictEqual(contentSummary(album("image"), "at the beach"), "📷 Photo at the beach")
  })
})

describe("formatting", () => {
  it("formats durations and sizes", () => {
    assert.strictEqual(formatDuration(0), "0:00")
    assert.strictEqual(formatDuration(12_900), "0:12")
    assert.strictEqual(formatDuration(185_000), "3:05")
    assert.strictEqual(formatDuration(3_723_000), "1:02:03")
    assert.strictEqual(formatBytes(0), "0 B")
    assert.strictEqual(formatBytes(512), "512 B")
    assert.strictEqual(formatBytes(1536), "1.5 KB")
    assert.strictEqual(formatBytes(12 * 1024 * 1024), "12 MB")
  })
})

describe("albumLayout", () => {
  it("lays out 1–10 tiles in reading order, rows of width 1, at most 3 rows", () => {
    assert.deepStrictEqual(albumLayout([]), [])
    for (let n = 1; n <= 10; n++) {
      const rows = albumLayout(Array.from({ length: n }, (_, i) => [1, 1.5, 0.7][i % 3]!))
      assert.isAtMost(rows.length, 3)
      assert.deepStrictEqual(
        rows.flatMap((r) => r.tiles.map((t) => t.index)),
        Array.from({ length: n }, (_, i) => i),
      )
      for (const r of rows) {
        assert.closeTo(
          r.tiles.reduce((a, t) => a + t.width, 0),
          1,
          1e-9,
        )
        assert.isAbove(r.height, 0)
      }
    }
  })

  it("keeps a lone tile's ratio (clamped) and survives bad ratios", () => {
    assert.closeTo(albumLayout([1.5])[0]!.height, 1 / 1.5, 1e-9)
    assert.closeTo(albumLayout([10])[0]!.height, 0.5, 1e-9)
    assert.strictEqual(albumLayout([0, NaN, -1]).flatMap((r) => r.tiles).length, 3)
  })

  it("puts two wide shots one above the other and two tall ones side by side", () => {
    assert.strictEqual(albumLayout([1.6, 1.6]).length, 2)
    assert.strictEqual(albumLayout([0.6, 0.6]).length, 1)
  })
})

const poll = (ids: Array<string>, counts: Array<number>, extra: Partial<PollContent> = {}): PollContent => ({
  _tag: "poll",
  poll: {
    question: "Lunch?",
    options: ids.map((id) => ({ id: lid(id), text: id })),
    multiple: false,
    anonymous: false,
  },
  tallies: ids.map((id, i) => ({ optionId: lid(id), count: counts[i] ?? 0, memberIds: [] })),
  voters: counts.reduce((a, b) => a + b, 0),
  mine: [],
  closed: false,
  ...extra,
})

describe("poll helpers", () => {
  it("percentages sum to 100 and are 0 without votes", () => {
    assert.deepStrictEqual(pollPercents(poll(["a", "b", "c"], [1, 1, 1])), [34, 33, 33])
    assert.deepStrictEqual(pollPercents(poll(["a", "b"], [0, 0])), [0, 0])
    for (const counts of [
      [3, 7, 11],
      [1, 0, 0],
      [5, 5],
      [2, 3, 5, 7, 11],
    ])
      assert.strictEqual(
        pollPercents(
          poll(
            counts.map((_, i) => `o${i}`),
            counts,
          ),
        ).reduce((a, b) => a + b, 0),
        100,
      )
  })

  it("finds the leader, first on a tie, null without votes", () => {
    assert.strictEqual(pollLeader(poll(["a", "b"], [1, 3])), "b")
    assert.strictEqual(pollLeader(poll(["a", "b"], [2, 2])), "a")
    assert.strictEqual(pollLeader(poll(["a", "b"], [0, 0])), null)
  })

  it("decides who votes and closes, and what a tap does", () => {
    assert.isTrue(canVote(poll(["a"], [])))
    assert.isFalse(canVote(poll(["a"], [], { closed: true })))
    const m = { authorId: "p_1", deletedAt: null }
    assert.isTrue(canClose(m, poll(["a"], []), "p_1"))
    assert.isFalse(canClose(m, poll(["a"], []), "p_2"))
    assert.isFalse(canClose(m, poll(["a"], [], { closed: true }), "p_1"))
    assert.isFalse(canClose({ ...m, deletedAt: 1 }, poll(["a"], []), "p_1"))
    assert.deepStrictEqual(nextVotes(poll(["a", "b"], [], { mine: [lid("a")] }), lid("b")), ["b"])
    const multi = poll(["a", "b"], [], { mine: [lid("a")] })
    const many = { ...multi, poll: { ...multi.poll, multiple: true } }
    assert.deepStrictEqual(nextVotes(many, lid("b")), ["a", "b"])
    assert.deepStrictEqual(nextVotes(many, lid("a")), [])
  })
})

const todo = (ids: Array<string>, done: Array<string>, othersCanMark = false): TodoContent => ({
  _tag: "todo",
  todo: { title: "Trip", items: ids.map((id) => ({ id: lid(id), text: id })), othersCanMark },
  done: done.map((id) => ({ itemId: lid(id), by: "p_1" as never, at: 1 as never })),
})

describe("to-do helpers", () => {
  it("counts done items and decides who may mark", () => {
    assert.deepStrictEqual(checklistProgress(todo(["a", "b", "c"], ["b"])), { done: 1, total: 3, label: "1 of 3 done" })
    const m = { authorId: "p_1", deletedAt: null }
    assert.isTrue(canMark(m, todo(["a"], []), "p_1"))
    assert.isFalse(canMark(m, todo(["a"], []), "p_2"))
    assert.isTrue(canMark(m, todo(["a"], [], true), "p_2"))
    assert.isFalse(canMark({ ...m, deletedAt: 1 }, todo(["a"], [], true), "p_1"))
  })
})

describe("waveformFromSamples", () => {
  it("gives 64 bars of 0–31, loudest 31", () => {
    const samples = new Float32Array(6400).map((_, i) => Math.sin(i / 50) * (i / 6400))
    const bars = waveformFromSamples(samples)
    assert.strictEqual(bars.length, 64)
    assert.strictEqual(Math.max(...bars), 31)
    assert.isTrue(bars.every((b) => Number.isInteger(b) && b >= 0 && b <= 31))
  })

  it("keeps silence and short input at 0 bars of the right length", () => {
    assert.deepStrictEqual(waveformFromSamples(new Float32Array(1000)), Array(64).fill(0))
    assert.strictEqual(waveformFromSamples(new Float32Array(0)).length, 64)
    assert.strictEqual(waveformFromSamples(new Float32Array([1, -1])).length, 64)
  })
})

describe("locationUrl", () => {
  const l = { latitude: 24.7, longitude: 46.7, title: "Cafe Nawah" }
  it("builds one URL per platform", () => {
    assert.strictEqual(locationUrl(l, "ios"), "https://maps.apple.com/?ll=24.7,46.7&q=Cafe%20Nawah")
    assert.strictEqual(locationUrl(l, "android"), "geo:24.7,46.7?q=24.7,46.7(Cafe%20Nawah)")
    assert.strictEqual(locationUrl(l, "web"), "https://www.openstreetmap.org/?mlat=24.7&mlon=46.7#map=16/24.7/46.7")
  })
})

describe("attach reducer", () => {
  const item = (key: string) => ({ key })
  it("selects in order, toggles off, caps at 10, resets on tab change", () => {
    let s = attachInitial<{ key: string }>()
    for (let i = 0; i < 12; i++) s = attachReduce(s, { _tag: "Toggle", item: item(`k${i}`) })
    assert.strictEqual(s.selected.length, 10)
    assert.strictEqual(s.selected[0]!.key, "k0")
    s = attachReduce(s, { _tag: "Toggle", item: item("k0") })
    assert.strictEqual(s.selected.length, 9)
    assert.strictEqual(s.selected[0]!.key, "k1")
    s = attachReduce(s, { _tag: "Expand", expanded: true })
    assert.isTrue(s.expanded)
    s = attachReduce(s, { _tag: "Tab", tab: "file" })
    assert.deepStrictEqual([s.tab, s.selected.length, s.expanded], ["file", 0, true])
    s = attachReduce(attachReduce(s, { _tag: "Toggle", item: item("a") }), { _tag: "Clear" })
    assert.strictEqual(s.selected.length, 0)
  })
})
