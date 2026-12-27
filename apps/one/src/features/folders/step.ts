/** Which way a swipe over the Folder tabs goes: +1 the next one, -1 the one before, 0 not far or fast enough. `x` and
 *  `velocity` are toward the line's end. */
export const folderStep = (x: number, velocity: number): -1 | 0 | 1 =>
  Math.abs(x) < 24 || (Math.abs(x) < 48 && Math.abs(velocity) < 300) ? 0 : x < 0 ? 1 : -1
