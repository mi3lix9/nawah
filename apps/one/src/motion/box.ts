export interface Box {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** Where an element is in the window, now. */
export const boxOf = (element: Pick<Element, "getBoundingClientRect">): Box => {
  const { left, top, width, height } = element.getBoundingClientRect()
  return { x: left, y: top, width, height }
}

/** The move and scale, from the top left corner, that draw what is laid out in `over` at `box`. */
export const flight = (box: Box, over: Box) => ({
  x: box.x - over.x,
  y: box.y - over.y,
  scaleX: over.width === 0 ? 1 : box.width / over.width,
  scaleY: over.height === 0 ? 1 : box.height / over.height,
})
