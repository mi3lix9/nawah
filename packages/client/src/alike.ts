/** Two values from the server that say the same: lists, plain objects and what is in them. */
export const alike = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  if (Array.isArray(a) || Array.isArray(b))
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => alike(x, b[i]))
  if (Object.getPrototypeOf(a) !== Object.prototype || Object.getPrototypeOf(b) !== Object.prototype) return false
  const [x, y] = [a, b] as [Record<string, unknown>, Record<string, unknown>]
  const keys = Object.keys(x)
  return keys.length === Object.keys(y).length && keys.every((k) => k in y && alike(x[k], y[k]))
}

/** `now`, or the one from before when it says the same: whoever draws it sees that nothing changed. */
export const kept = <A>(before: A | undefined, now: A): A => (before !== undefined && alike(before, now) ? before : now)
