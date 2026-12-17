// Wallpaper doodle patterns: original line art, drawn here as SVG. Each pattern is one seamless square tile of
// small 24×24 doodles scattered on a staggered grid; the theme picks the stroke color and opacity.
// Pure TS (no DOM): web paints the tile as a CSS background; mobile can draw the same SVG later.

/** 24×24 doodles, stroke only. */
const ICONS = {
  // chat
  bubble: "<path d='M4 6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-7l-4 4v-4a2 2 0 0 1-2-2z'/>",
  at: "<circle cx='12' cy='12' r='3.5'/><path d='M15.5 12v1.5a2.5 2.5 0 0 0 5 0V12a8.5 8.5 0 1 0-3.4 6.8'/>",
  hash: "<path d='M9.5 4 7.5 20M16.5 4l-2 16M4.5 9h15M4 15h15'/>",
  heart: "<path d='M12 20s-7.5-4.6-7.5-10.2A4.1 4.1 0 0 1 12 7.4a4.1 4.1 0 0 1 7.5 2.4C19.5 15.4 12 20 12 20z'/>",
  smile: "<circle cx='12' cy='12' r='8.5'/><path d='M8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5v.5M15 9.5v.5'/>",
  send: "<path d='M20.5 3.5 3.5 10.5l7 2.5 2.5 7zM10.5 13l10-9.5'/>",
  typing: "<rect x='3' y='7' width='18' height='10' rx='5'/><path d='M8.5 12h.01M12 12h.01M15.5 12h.01'/>",
  // tech
  code: "<path d='M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 4l-3 16'/>",
  terminal: "<rect x='3' y='5' width='18' height='14' rx='2.5'/><path d='M7 10l3 2-3 2M12.5 15H17'/>",
  gear: "<circle cx='12' cy='12' r='3'/><circle cx='12' cy='12' r='6.5'/><path d='M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1'/>",
  bolt: "<path d='M13.5 2.5 4.5 14h7l-1 7.5 9-11.5h-7z'/>",
  chip: "<rect x='7' y='7' width='10' height='10' rx='1.5'/><path d='M10 3.5V7M14 3.5V7M10 17v3.5M14 17v3.5M3.5 10H7M3.5 14H7M17 10h3.5M17 14h3.5'/>",
  cursor: "<path d='M5 3.5 19 10l-6.2 2-2.3 6.5z'/>",
  braces:
    "<path d='M9 4C7 4 6.5 5 6.5 7v2c0 1.5-1 3-2.5 3 1.5 0 2.5 1.5 2.5 3v2c0 2 .5 3 2.5 3M15 4c2 0 2.5 1 2.5 3v2c0 1.5 1 3 2.5 3-1.5 0-2.5 1.5-2.5 3v2c0 2-.5 3-2.5 3'/>",
  // nature
  leaf: "<path d='M5 19C5 10.5 10 5.5 20 4c-1.2 10-6.5 15-15 15zM5 19l8-8'/>",
  flower:
    "<circle cx='12' cy='7' r='3'/><circle cx='16.8' cy='10.5' r='3'/><circle cx='15' cy='16' r='3'/><circle cx='9' cy='16' r='3'/><circle cx='7.2' cy='10.5' r='3'/><circle cx='12' cy='12' r='1.2'/>",
  sun: "<circle cx='12' cy='12' r='4'/><path d='M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8'/>",
  cloud: "<path d='M7 18a4 4 0 0 1-.4-8A5.5 5.5 0 0 1 17 8.6a4.7 4.7 0 0 1 .5 9.4z'/>",
  wave: "<path d='M2.5 9.5c3-3 5.5-3 8.5 0s5.5 3 8.5 0M2.5 15.5c3-3 5.5-3 8.5 0s5.5 3 8.5 0'/>",
  mountain: "<path d='M2.5 19.5 9 8.5l4 6.5 3-4 5.5 8.5z'/>",
  drop: "<path d='M12 3.5s6 6.8 6 10.8a6 6 0 0 1-12 0c0-4 6-10.8 6-10.8z'/>",
  // shapes
  ring: "<circle cx='12' cy='12' r='6.5'/>",
  tri: "<path d='M12 4.5l8 14H4z'/>",
  diamond: "<path d='M12 3.5 20.5 12 12 20.5 3.5 12z'/>",
  squiggle: "<path d='M2.5 12c2-4 4.5-4 6.5 0s4.5 4 6.5 0 4.5-4 6 0'/>",
  plus: "<path d='M12 5v14M5 12h14'/>",
  half: "<path d='M4 16a8 8 0 0 1 16 0z'/>",
  dots: "<path d='M6 6h.01M12 6h.01M18 6h.01M6 12h.01M12 12h.01M18 12h.01M6 18h.01M12 18h.01M18 18h.01'/>",
  // space
  star: "<path d='M12 3.5l2.5 5.4 5.9.7-4.4 4 1.2 5.9L12 16.6l-5.2 2.9 1.2-5.9-4.4-4 5.9-.7z'/>",
  moon: "<path d='M19.5 14.5A8 8 0 1 1 9.5 4.5a6.3 6.3 0 0 0 10 10z'/>",
  planet: "<circle cx='12' cy='12' r='5'/><ellipse cx='12' cy='12' rx='10.5' ry='3' transform='rotate(-20 12 12)'/>",
  sparkle: "<path d='M12 3c.6 5 2.4 7.4 9 9-6.6 1.6-8.4 4-9 9-.6-5-2.4-7.4-9-9 6.6-1.6 8.4-4 9-9z'/>",
  rocket: "<path d='M12 2.5c3.2 2.2 5 6.3 4 11.5l-2 3h-4l-2-3c-1-5.2.8-9.3 4-11.5zM10 17l-2 4M14 17l2 4M12 9.5v.01'/>",
  comet: "<circle cx='17' cy='7' r='2.5'/><path d='M15 9 4 20M13 6.5 6 13.5M17.5 11 11 17.5'/>",
} as const
type IconName = keyof typeof ICONS

export const PATTERN_IDS = ["chat", "tech", "nature", "shapes", "space"] as const
export type PatternId = (typeof PATTERN_IDS)[number]
export const DEFAULT_PATTERN: PatternId = "chat"
export const isPatternId = (s: string): s is PatternId => (PATTERN_IDS as ReadonlyArray<string>).includes(s)

const SETS: Record<PatternId, ReadonlyArray<IconName>> = {
  chat: ["bubble", "at", "heart", "hash", "smile", "send", "typing", "sparkle"],
  tech: ["code", "terminal", "gear", "bolt", "chip", "cursor", "braces", "dots"],
  nature: ["leaf", "flower", "sun", "cloud", "wave", "mountain", "drop", "sparkle"],
  shapes: ["ring", "tri", "diamond", "squiggle", "plus", "half", "dots", "star"],
  space: ["star", "moon", "planet", "sparkle", "rocket", "comet", "ring", "dots"],
}

/** Tile side in CSS px; the CSS draws the tile at this size. */
export const PATTERN_TILE = 288
const CELL = 48
const N = PATTERN_TILE / CELL

const round = (n: number) => Math.round(n * 10) / 10

/** One tile: doodles on a 6×6 grid, odd rows shifted half a cell, each jittered, turned and sized a little.
 *  A doodle crossing an edge is drawn again on the other side, so the tile repeats without seams. */
const tile = (id: PatternId): string => {
  const set = SETS[id]
  let seed = id.split("").reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32
  const uses: Array<string> = []
  for (let row = 0; row < N; row++)
    for (let col = 0; col < N; col++) {
      const name = set[(row * 3 + col * (row % 2 ? 5 : 1)) % set.length]!
      const s = 0.8 + rnd() * 0.5
      const x = col * CELL + (row % 2) * (CELL / 2) + (CELL - 24 * s) / 2 + (rnd() - 0.5) * 16
      const y = row * CELL + (CELL - 24 * s) / 2 + (rnd() - 0.5) * 16
      const r = Math.round((rnd() - 0.5) * 60)
      // A turned doodle reaches up to ~6 px past its box.
      const near = (p: number) => [
        0,
        ...(p - 6 < 0 ? [PATTERN_TILE] : []),
        ...(p + 24 * s + 6 > PATTERN_TILE ? [-PATTERN_TILE] : []),
      ]
      for (const dx of near(x))
        for (const dy of near(y))
          uses.push(
            `<use href='#${name}' transform='translate(${round(x + dx)} ${round(y + dy)}) scale(${round(s * 100) / 100}) rotate(${r} 12 12)'/>`,
          )
    }
  const used = [...new Set(set)]
  return `<defs>${used.map((n) => `<g id='${n}'>${ICONS[n]}</g>`).join("")}</defs>${uses.join("")}`
}

const TILES = Object.fromEntries(PATTERN_IDS.map((id) => [id, tile(id)])) as Record<PatternId, string>

/** The tile as an SVG document, stroked in `color` at `opacity`. */
export const patternSvg = (id: PatternId, color: string, opacity: number) =>
  `<svg xmlns='http://www.w3.org/2000/svg' width='${PATTERN_TILE}' height='${PATTERN_TILE}' viewBox='0 0 ${PATTERN_TILE} ${PATTERN_TILE}'>` +
  `<g fill='none' stroke='${color}' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round' opacity='${opacity}'>` +
  TILES[id] +
  `</g></svg>`

/** A CSS `url(...)` of the tile. Only `#`, `<`, `>` and `%` need escaping when attributes use single quotes. */
export const patternUrl = (id: PatternId, color: string, opacity: number) =>
  `url("data:image/svg+xml,${patternSvg(id, color, opacity).replace(/[%#<>]/g, encodeURIComponent)}")`
