// Where a popover or a menu goes: arithmetic only, in the window's coordinates.

/** A box on screen: an opener's, or a press (w = h = 0). */
export interface Anchor {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

export const anchorOf = (el: unknown): Anchor => {
  const r = (
    el as { getBoundingClientRect?: () => { left: number; top: number; width: number; height: number } } | null
  )?.getBoundingClientRect?.()
  return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : { x: 0, y: 0, w: 0, h: 0 }
}

const GUTTER = 12
const GAP = 6

export interface Placed {
  readonly left: number
  /** One of the two: a card over its opener is held by its bottom edge, so it grows away from it. */
  readonly top?: number
  readonly bottom?: number
  readonly maxHeight: number
  /** Where it grows from. */
  readonly transformOrigin: string
}

/**
 * Under the opener, or over it when there is no room under it (`side: "top"` asks for over first); its start edge on
 * the opener's (`align: "end"`: its end edge). Always inside the window, and over what it keeps free at its bottom.
 */
export const place = (
  at: Anchor,
  size: { readonly w: number; readonly h: number },
  win: { readonly w: number; readonly h: number; readonly keep?: number },
  o: {
    readonly rtl: boolean
    readonly side?: "top" | "bottom" | undefined
    readonly align?: "start" | "center" | "end" | undefined
  },
): Placed => {
  const end = win.h - (win.keep ?? 0) - GUTTER
  const under = end - (at.y + at.h) - GAP
  const foot = Math.min(at.y - GAP, end)
  const over = foot - GUTTER
  const fitsUnder = size.h <= under
  const fitsOver = size.h <= over
  const top = o.side === "top" ? fitsOver || (!fitsUnder && over > under) : !fitsUnder && (fitsOver || over > under)
  const atLeft = o.align === "center" ? null : (o.align === "end") === o.rtl
  const wanted = atLeft === null ? at.x + at.w / 2 - size.w / 2 : atLeft ? at.x : at.x + at.w - size.w
  const left = Math.max(GUTTER, Math.min(wanted, win.w - size.w - GUTTER))
  const originX = Math.max(0, Math.min(at.x + at.w / 2 - left, size.w))
  const room = top ? over : under
  // Neither side holds it: it slides over its opener rather than scroll in a slit.
  if (size.h > room) {
    const from = Math.max(GUTTER, end - size.h)
    return {
      left,
      top: from,
      // It may grow while it is open (a row more): from here it scrolls.
      maxHeight: end - from,
      transformOrigin: `${originX}px ${top ? "bottom" : "top"}`,
    }
  }
  return top
    ? { left, bottom: win.h - foot, maxHeight: over, transformOrigin: `${originX}px bottom` }
    : { left, top: at.y + at.h + GAP, maxHeight: under, transformOrigin: `${originX}px top` }
}

/** Where a pressed element stands while its menu is a sheet: where it was, or as far up as clears the sheet; its top
 *  stays on screen, and what is longer than the room is cut. */
export const liftTo = (at: { readonly y: number; readonly h: number }, sheetTop: number) => {
  const top = 2 * GUTTER
  return {
    top: Math.max(top, Math.min(at.y, sheetTop - GUTTER - at.h)),
    maxHeight: Math.max(0, sheetTop - GUTTER - top),
  }
}
