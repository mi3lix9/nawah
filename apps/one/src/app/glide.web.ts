import type { Glide } from "./glide.ts"
import type { PaneId } from "./panes.ts"

/** The browser's compositor plays it: a page that is being drawn doesn't hold it up. */
export const glide = (
  tracks: ReadonlyArray<{ readonly id: PaneId; readonly xs: ReadonlyArray<number> }>,
  step: number,
): Glide | null => {
  const playing = tracks.flatMap(({ id, xs }) => {
    const el = document.querySelector(`[data-pane="${id}"]`)
    if (!el?.animate) return []
    return el.animate(
      xs.map((x) => ({ transform: `translateX(${x}px)` })),
      { duration: (xs.length - 1) * step, easing: "linear", fill: "forwards" },
    )
  })
  const [one] = playing
  if (!one) return null
  return {
    started: one.ready.then(
      () => Math.max(0, performance.now() - Number(one.startTime ?? performance.now())),
      () => 0,
    ),
    stop: () => playing.forEach((a) => a.cancel()),
  }
}
