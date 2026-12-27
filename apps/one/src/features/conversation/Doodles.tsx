// Native: the chat wallpaper's doodles. The native engine doesn't paint an SVG data URL as a background, so the theme's
// tile (the `--wallpaper-pattern` token, the same markup the web paints) is a picture, repeated. Not inline SVG: Android
// draws that anew in every frame of everything that moves, 250 MB of bitmaps for the tiles of all panes.
import { PATTERN_TILE } from "@nawah/ui/theme"
import { useAppearance } from "../../app/appearance.ts"

type Node = { tag: string; attrs: Record<string, string>; kids: Array<Node> }

/** The tile's markup as a tree, with each `<use href='#id'>` replaced by a `<g>` of that def's shapes. */
const parse = (svg: string): Node => {
  const root: Node = { tag: "root", attrs: {}, kids: [] }
  const stack = [root]
  for (const [, close, tag, rest, self] of svg.matchAll(/<(\/?)(\w+)([^>]*?)(\/?)>/g)) {
    if (close) {
      stack.pop()
      continue
    }
    const attrs = Object.fromEntries([...rest!.matchAll(/([\w:-]+)='([^']*)'/g)].map(([, k, v]) => [k!, v!]))
    const node: Node = { tag: tag!, attrs, kids: [] }
    stack.at(-1)!.kids.push(node)
    if (!self) stack.push(node)
  }
  const svgNode = root.kids[0]!
  const defs = new Map<string, Array<Node>>()
  for (const d of svgNode.kids.find((k) => k.tag === "g")?.kids.find((k) => k.tag === "defs")?.kids ?? [])
    defs.set(d.attrs["id"] ?? "", d.kids)
  const resolve = (n: Node): Node =>
    n.tag === "use"
      ? {
          tag: "g",
          attrs: { transform: n.attrs["transform"] ?? "" },
          kids: defs.get((n.attrs["href"] ?? "").slice(1)) ?? [],
        }
      : { ...n, kids: n.kids.filter((k) => k.tag !== "defs").map(resolve) }
  return resolve(svgNode)
}

const markup = (n: Node): string =>
  `<${n.tag}${Object.entries(n.attrs)
    .map(([k, v]) => ` ${k}="${v}"`)
    .join("")}>${n.kids.map(markup).join("")}</${n.tag}>`

const cache = new Map<string, string>()
const tileOf = (token: string): string | null => {
  const m = /^url\("data:image\/svg\+xml,(.*)"\)$/.exec(token)
  if (!m) return null
  let tile = cache.get(token)
  if (tile === undefined)
    cache.set(token, (tile = `data:image/svg+xml,${encodeURIComponent(markup(parse(decodeURIComponent(m[1]!))))}`))
  return tile
}

/** Enough tiles to cover a phone or an unfolded foldable. */
const COLS = 4
const ROWS = 5

export const Doodles = () => {
  const tile = tileOf(useAppearance().vars["--wallpaper-pattern"] ?? "none")
  if (!tile) return null
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="flex flex-wrap" style={{ width: COLS * PATTERN_TILE }}>
        {Array.from({ length: COLS * ROWS }, (_, i) => (
          <img key={i} src={tile} alt="" style={{ width: PATTERN_TILE, height: PATTERN_TILE }} />
        ))}
      </div>
    </div>
  )
}
