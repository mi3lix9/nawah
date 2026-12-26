/** Let go past a third of its height, or flicked this fast (px/s), it closes. */
const FLICK = 600
export const closes = (moved: number, height: number, speed: number) =>
  speed > FLICK || (moved > height / 3 && speed > -FLICK / 2)
