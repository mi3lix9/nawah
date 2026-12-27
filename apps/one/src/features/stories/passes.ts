import type { Value } from "one/values"

/** Waits until `value` gets as far as `to` on its way; false when something else took it over first. `move`: what its
 *  spring gives. (Not its speed: that is still 0 in the first frame on a slow phone, and the next Story never came.) */
export const passes = (
  value: Pick<Value<number>, "get">,
  to: number,
  move: Promise<boolean>,
  frame: (look: () => void) => unknown = (look) => requestAnimationFrame(look),
): Promise<boolean> =>
  new Promise((done) => {
    let over = false
    const end = (went: boolean) => {
      over = true
      done(went)
    }
    void move.then(end)
    const look = () => {
      if (over) return
      const now = value.get()
      if (to < 0 ? now <= to : now >= to) end(true)
      else frame(look)
    }
    frame(look)
  })
