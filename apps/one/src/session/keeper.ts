// When what changes is kept: once it rests, but never later than `most` after the first change, and at once when the
// app goes away. Without a view or a store, so tests can drive its clock.
export interface Keeper {
  readonly changed: () => void
  /** Saves what waits, now. */
  readonly flush: () => void
}

export const keeper = (o: {
  readonly save: () => void
  readonly rest: number
  readonly most: number
  readonly now?: () => number
  /** Runs `f` after `ms`; returns how to stop it. */
  readonly after?: (ms: number, f: () => void) => () => void
}): Keeper => {
  const now = o.now ?? Date.now
  const after =
    o.after ??
    ((ms, f) => {
      const id = setTimeout(f, ms)
      return () => clearTimeout(id)
    })
  /** When the first change that isn't saved yet came. */
  let since: number | null = null
  let stop = () => {}
  const flush = () => {
    stop()
    if (since === null) return
    since = null
    o.save()
  }
  return {
    changed: () => {
      since ??= now()
      stop()
      stop = after(Math.max(0, Math.min(o.rest, since + o.most - now())), flush)
    },
    flush,
  }
}
