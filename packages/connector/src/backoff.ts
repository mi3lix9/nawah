import { Duration } from "effect"

/** 1 s, 2 s, 4 s … capped at 30 s, with up to 50% jitter taken off. `random` is injectable for tests. */
export const backoff = (attempt: number, random: () => number = Math.random): Duration.Duration => {
  const base = Math.min(30_000, 1_000 * 2 ** Math.max(0, attempt))
  return Duration.millis(Math.round(base * (1 - random() * 0.5)))
}
