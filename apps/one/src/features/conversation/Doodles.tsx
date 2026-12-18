// Native: the chat wallpaper's doodles. The native engine doesn't paint an SVG data URL as a background, so the theme's
// tile (the `--wallpaper-pattern` token, the same markup the web paints) is drawn as inline SVG, repeated.
import { PATTERN_TILE } from "@nawah/ui/theme"
import { createElement, type ReactNode } from "react"
import { useAppearance } from "../../app/appearance.ts"

type Node = { tag: string; attrs: Record<string, string>; kids: Array<Node> }

const camel = (k: string) => k.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())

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

const render = (n: Node, key: number): ReactNode => {
  const props: Record<string, unknown> = { key }
  for (const [k, v] of Object.entries(n.attrs)) if (k !== "xmlns" && k !== "id") props[camel(k)] = v
  return createElement(n.tag, props, ...n.kids.map(render))
}

const cache = new Map<string, ReactNode>()
const tileOf = (token: string): ReactNode | null => {
  const m = /^url\("data:image\/svg\+xml,(.*)"\)$/.exec(token)
  if (!m) return null
  let tile = cache.get(token)
  if (tile === undefined) cache.set(token, (tile = render(parse(decodeURIComponent(m[1]!)), 0)))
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
          <div key={i} style={{ width: PATTERN_TILE, height: PATTERN_TILE }}>
            {tile}
          </div>
        ))}
      </div>
    </div>
  )
}
