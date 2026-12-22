/**
 * A sliding-window counter per key, in memory (one per server). `hit` records one more event when it fits and answers
 * whether it did. Keys whose window emptied are purged as time goes on, so the map never outgrows the busy keys.
 */
export const slidingLimiter = (limit: number, windowMs: number) => {
  const windows = new Map<string, Array<number>>()
  let lastPurge = Number.NEGATIVE_INFINITY

  const purge = (t: number) => {
    if (t - lastPurge < windowMs) return
    lastPurge = t
    for (const [key, stamps] of windows) if (stamps.every((s) => t - s >= windowMs)) windows.delete(key)
  }

  const recent = (key: string, t: number) => (windows.get(key) ?? []).filter((s) => t - s < windowMs)

  return {
    /** One more event for `key` at `t`, if it fits: true when it was recorded. */
    hit(key: string, t: number): boolean {
      purge(t)
      const r = recent(key, t)
      if (r.length >= limit) {
        windows.set(key, r)
        return false
      }
      r.push(t)
      windows.set(key, r)
      return true
    },
    /** Milliseconds until `key` has room again; 0 when it has now. */
    wait(key: string, t: number): number {
      const r = recent(key, t)
      return r.length < limit ? 0 : r[r.length - limit]! + windowMs - t
    },
    /** Keys held now (for tests). */
    get size(): number {
      return windows.size
    },
  }
}
