import type { Html } from "effect/ui/html"
import { FILLED, MIRRORED, paths, type IconName } from "./iconPaths.ts"

export type { IconName }

export const Icon = <M>(h: Html.H<M>, name: IconName, size = 18) =>
  h.svg
    .class("shrink-0", MIRRORED.has(name) && "rtl:-scale-x-100")
    .attrs({
      viewBox: "0 0 24 24",
      width: String(size),
      height: String(size),
      fill: FILLED.has(name) ? "currentColor" : "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
    })
    .children(paths[name].map((d) => h.path.attr("d", d)))
