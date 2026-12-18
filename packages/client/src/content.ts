// Pure helpers for rich message content (specs/rich-messages/SPEC.md, PR 1).
import type { Content, LocalId, Location } from "@nawah/contracts"
import { WAVEFORM_BARS } from "@nawah/contracts"

/** One line for a content message; it lives in contracts so the server says the same. */
export { contentSummary, formatDuration } from "@nawah/contracts"
type Author = { readonly authorId: string; readonly deletedAt: number | null }

type Of<T extends Content["_tag"]> = Extract<Content, { readonly _tag: T }>
export type PollContent = Of<"poll">
export type TodoContent = Of<"todo">

// ── formatting ──────────────────────────────────────────────────────────────────────────────────

/** `512 B`, `1.5 KB`, `12 MB`: one decimal below 10, none above (1024-based). */
export const formatBytes = (bytes: number): string => {
  const units = ["B", "KB", "MB", "GB"]
  let n = Math.max(0, bytes)
  let u = 0
  while (n >= 1024 && u < units.length - 1) {
    n /= 1024
    u++
  }
  return `${u === 0 || n >= 9.95 ? Math.round(n) : n.toFixed(1)} ${units[u]}`
}

// ── album layout ────────────────────────────────────────────────────────────────────────────────

export interface AlbumRow {
  /** The row's height as a fraction of the album's width. */
  readonly height: number
  /** In reading order; `width` is a fraction of the row (they sum to 1). Tiles are cropped to fit (cover). */
  readonly tiles: ReadonlyArray<{ readonly index: number; readonly width: number }>
}

/** An album is about this tall relative to its width (Telegram keeps it a little under square). */
const ALBUM_TARGET = 0.8

/** Splits `n` into `rows` consecutive groups, as every list of group sizes. */
const splits = (n: number, rows: number): Array<Array<number>> =>
  rows === 1
    ? [[n]]
    : Array.from({ length: n - rows + 1 }, (_, i) => i + 1).flatMap((k) =>
        splits(n - k, rows - 1).map((rest) => [k, ...rest]),
      )

/**
 * Telegram's mosaic for 1–10 tiles from their width/height ratios: tiles of a row share a height and their widths follow
 * their ratios (clamped so a panorama or a tall shot still gets a sane tile); of every split into 1–3 rows the one whose total
 * height is closest to ALBUM_TARGET wins, a lone tile keeping its own ratio. shortcut: no Telegram-style tall left tile, upgrade if it looks off.
 */
export const albumLayout = (ratios: ReadonlyArray<number>): Array<AlbumRow> => {
  const n = ratios.length
  if (n === 0) return []
  const r = ratios.map((x) => (Number.isFinite(x) && x > 0 ? Math.min(2, Math.max(0.5, x)) : 1))
  let best: Array<number> = [n]
  let bestScore = Infinity
  for (let rows = 1; rows <= Math.min(3, n); rows++)
    for (const split of splits(n, rows)) {
      let at = 0
      let height = 0
      for (const k of split) height += 1 / r.slice(at, (at += k)).reduce((a, b) => a + b, 0)
      const score = n === 1 ? 0 : Math.abs(height - ALBUM_TARGET) + 0.02 * (rows - 1)
      if (score < bestScore) {
        bestScore = score
        best = split
      }
    }
  let at = 0
  return best.map((k) => {
    const row = r.slice(at, at + k)
    const sum = row.reduce((a, b) => a + b, 0)
    const out = { height: 1 / sum, tiles: row.map((x, i) => ({ index: at + i, width: x / sum })) }
    at += k
    return out
  })
}

// ── poll ────────────────────────────────────────────────────────────────────────────────────────

/** Percent of all votes for each option, in option order, summing to exactly 100 (largest remainder); all 0 with no votes. */
export const pollPercents = (poll: PollContent): Array<number> => {
  const counts = poll.poll.options.map((o) => poll.tallies.find((t) => t.optionId === o.id)?.count ?? 0)
  const total = counts.reduce((a, b) => a + b, 0)
  if (total === 0) return counts.map(() => 0)
  const exact = counts.map((c) => (c * 100) / total)
  const out = exact.map(Math.floor)
  const byRemainder = exact.map((x, i) => [x - out[i]!, i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1])
  const missing = 100 - out.reduce((a, b) => a + b, 0)
  for (let k = 0; k < missing; k++) out[byRemainder[k]![1]!]!++
  return out
}

/** The option with the most votes (the first on a tie); null with no votes. */
export const pollLeader = (poll: PollContent): LocalId | null => {
  let best: LocalId | null = null
  let most = 0
  for (const o of poll.poll.options) {
    const c = poll.tallies.find((t) => t.optionId === o.id)?.count ?? 0
    if (c > most) {
      most = c
      best = o.id
    }
  }
  return best
}

/** Anyone in the conversation may vote (or change or take back their votes) until the poll closes. */
export const canVote = (poll: PollContent): boolean => !poll.closed

/** Only the poll's author closes it, once. */
export const canClose = (m: Author, poll: PollContent, me: string): boolean =>
  !poll.closed && m.deletedAt === null && m.authorId === me

/** The votes after tapping `optionId`: a single-choice poll takes only that one; a multiple one toggles it. */
export const nextVotes = (poll: PollContent, optionId: LocalId): Array<LocalId> =>
  !poll.poll.multiple
    ? [optionId]
    : poll.mine.includes(optionId)
      ? poll.mine.filter((x) => x !== optionId)
      : [...poll.mine, optionId]

// ── to-do list ──────────────────────────────────────────────────────────────────────────────────

/** `{ done: 3, total: 5, label: "3 of 5 done" }`. */
export const checklistProgress = (c: TodoContent) => {
  const total = c.todo.items.length
  const done = c.todo.items.filter((i) => c.done.some((d) => d.itemId === i.id)).length
  return { done, total, label: `${done} of ${total} done` }
}

/** The author, or anyone when the list lets others mark; never on a deleted message. */
export const canMark = (m: Author, c: TodoContent, me: string): boolean =>
  m.deletedAt === null && (m.authorId === me || c.todo.othersCanMark)

// ── voice and location ──────────────────────────────────────────────────────────────────────────

/** 64 bars of 0–31 from raw samples: the peak of each slice, scaled so the loudest bar is 31 (silence stays 0). */
export const waveformFromSamples = (samples: Float32Array): Array<number> => {
  const per = Math.max(1, Math.ceil(samples.length / WAVEFORM_BARS))
  const peaks = Array.from({ length: WAVEFORM_BARS }, (_, b) => {
    let p = 0
    for (let i = b * per; i < Math.min(samples.length, (b + 1) * per); i++) p = Math.max(p, Math.abs(samples[i]!))
    return p
  })
  const max = Math.max(...peaks)
  return peaks.map((p) => (max === 0 ? 0 : Math.round((p / max) * 31)))
}

export type MapPlatform = "ios" | "android" | "web"

/** A link that opens the point in the platform's map app (web: OpenStreetMap). */
export const locationUrl = (l: Pick<Location, "latitude" | "longitude" | "title">, platform: MapPlatform): string => {
  const ll = `${l.latitude},${l.longitude}`
  const q = encodeURIComponent(l.title ?? ll)
  switch (platform) {
    case "ios":
      return `https://maps.apple.com/?ll=${ll}&q=${q}`
    case "android":
      return `geo:${ll}?q=${ll}(${q})`
    case "web":
      return `https://www.openstreetmap.org/?mlat=${l.latitude}&mlon=${l.longitude}#map=16/${l.latitude}/${l.longitude}`
  }
}
