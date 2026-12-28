// What the live region of the page says now.
let now = { n: 0, words: "" }
const listeners = new Set<() => void>()
export const spoken = () => now
export const onSpoken = (f: () => void) => (listeners.add(f), () => void listeners.delete(f))
export const setSpoken = (words: string) => {
  now = { n: now.n + 1, words }
  for (const f of listeners) f()
}
