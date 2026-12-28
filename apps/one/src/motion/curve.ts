import type { Spring } from "@nawah/ui/tokens"

export interface Leg {
  readonly from: number
  readonly to: number
  readonly token: Spring
  /** Units per second as it starts. */
  readonly velocity: number
}

/** Where a spring is `ms` after it started, and how fast: what One's own does, which goes by the clock too. So one that is
 *  started later from here goes on exactly as if it had run all along. (Both of ours are damped just under the limit.) */
export const springAt = ({ from, to, token, velocity }: Leg, ms: number): { at: number; velocity: number } => {
  const w = Math.sqrt(token.stiffness / token.mass)
  const decay = token.damping / (2 * token.mass)
  const turn = Math.sqrt(Math.max(1e-6, w * w - decay * decay))
  const t = ms / 1000
  const a = from - to
  const b = (velocity + decay * a) / turn
  const [sin, cos, fade] = [Math.sin(turn * t), Math.cos(turn * t), Math.exp(-decay * t)]
  return {
    at: to + fade * (a * cos + b * sin),
    velocity: fade * ((b * turn - decay * a) * cos - (a * turn + decay * b) * sin),
  }
}

/** How long until it stands within `near` of its end for good, in steps of `step` ms. */
export const restsAfter = (leg: Leg, near: number, step: number): number => {
  let ms = 0
  // Its speed counts as the way it still makes in a twentieth of a second.
  for (; ms < 3000; ms += step) {
    const { at, velocity } = springAt(leg, ms)
    if (Math.abs(at - leg.to) + Math.abs(velocity) / 20 < near) break
  }
  return ms
}
