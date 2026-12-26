import { fadeMs, type Spring } from "@nawah/ui/tokens"
import { type Value, Values } from "one/values"
import { reducedMotion } from "./reduced.ts"

const fades = new WeakMap<Value<number>, Value<number>>()

/** The opacity that goes with a moving value: 1, except under reduced motion, where the element fades in at the place
 *  it jumped to. Bind both: `motion={{ translateX: x, opacity: fadeOf(x) }}`. */
export const fadeOf = (value: Value<number>): Value<number> => {
  const made = fades.get(value)
  if (made) return made
  const opacity = Values.value(1)
  fades.set(value, opacity)
  return opacity
}

/**
 * Moves `value` to `to` with `snappy`, `smooth` or `bounce`; the only way to start a spring. Velocity is in units per
 * second: pass the finger's on release (`useDrag` gives it); left out, a value that is moving keeps its own. Resolves
 * true once at rest, false when something else took the value over. Under reduced motion it jumps.
 */
export const spring = (
  value: Value<number>,
  to: number,
  token: Spring,
  velocity: number = value.velocity(),
): Promise<boolean> => {
  if (!reducedMotion()) return value.setSource(Values.spring(to, { ...token, velocity }))
  const fade = value.get() === to ? undefined : fades.get(value)
  value.set(to)
  if (fade) {
    fade.set(0)
    void fade.setSource(Values.timing(1, { duration: fadeMs }))
  }
  return Promise.resolve(true)
}
