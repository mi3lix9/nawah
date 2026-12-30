import type { HomeRow } from "@nawah/contracts"
import { useEffect, useState } from "react"

/** Now, re-read when the next mute runs out, so the row, the folder tabs and the Chats badge count it again on time. */
export const useMuteClock = (home: ReadonlyArray<HomeRow>): number => {
  // The same until a mute runs out, so what is worked out from it can be kept.
  const [now, setNow] = useState(Date.now)
  const next = Math.min(
    ...home
      .flatMap((r) => [r.mutedUntil, ...(r.type === "group" ? r.roomNotify.map((n) => n.mutedUntil) : [])])
      .flatMap((until) => (until !== null && until > now ? [until] : [])),
  )
  useEffect(() => {
    // setTimeout caps at ~24.8 days; Forever (and anything that far) never fires here.
    const wait = next - Date.now()
    if (!Number.isFinite(next) || wait > 2_000_000_000) return
    const id = setTimeout(() => setNow(Date.now()), Math.max(0, wait) + 50)
    return () => clearTimeout(id)
  }, [next, now])
  return now
}
