import type { HomeRow } from "@nawah/contracts"
import { useEffect, useState } from "react"

/** Now, re-read when the next mute runs out, so the row, the folder tabs and the Chats badge count it again on time. */
export const useMuteClock = (home: ReadonlyArray<HomeRow>): number => {
  const [, tick] = useState(0)
  const now = Date.now()
  const next = home.reduce(
    (min, r) => (r.mutedUntil !== null && r.mutedUntil > now && r.mutedUntil < min ? r.mutedUntil : min),
    Number.POSITIVE_INFINITY,
  )
  useEffect(() => {
    // setTimeout caps at ~24.8 days; Forever (and anything that far) never fires here.
    const wait = next - Date.now()
    if (!Number.isFinite(next) || wait > 2_000_000_000) return
    const id = setTimeout(() => tick((n) => n + 1), Math.max(0, wait) + 50)
    return () => clearTimeout(id)
  }, [next])
  return now
}
