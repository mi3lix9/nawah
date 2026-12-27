// Calls that must reach the server one after another: ticks in a list that is saved whole, changes to the same Topics.
const last = new Map<string, Promise<unknown>>()

/** Runs `f` once everything asked for before it under `key` has ended, well or not. */
export const inOrder = <A>(key: string, f: () => Promise<A>): Promise<A> => {
  const mine = (last.get(key) ?? Promise.resolve()).then(f, f)
  last.set(key, mine)
  const end = () => {
    if (last.get(key) === mine) last.delete(key)
  }
  mine.then(end, end)
  return mine
}

/** Ends as the last one asked for does; at once when nothing is on its way. */
export const settled = (key: string): Promise<unknown> => last.get(key) ?? Promise.resolve()
