// The page's one live region for what happens in the open chat, on the web; a phone is told directly (./speak.android.ts).
// It is always there, since a reader only hears what comes into a region it knows, and outside what a sheet makes inert.
import { useEffect, useSyncExternalStore } from "react"
import { onSpoken, setSpoken, spoken } from "./spoken.ts"

/** Then it goes: somebody who reads the page line by line shouldn't come upon it. */
const GONE = 8000

export const LiveRegion = () => {
  const { n, words } = useSyncExternalStore(onSpoken, spoken, spoken)
  useEffect(() => {
    if (words === "") return
    const timer = setTimeout(() => setSpoken(""), GONE)
    return () => clearTimeout(timer)
  }, [n, words])
  if (process.env.ONE_PLATFORM !== "web") return null
  return (
    <div data-announcer="" data-over="" aria-live="polite" aria-atomic="true" className="sr-only">
      {/* Another element each time: the same words twice are said twice. */}
      {words === "" ? null : <p key={n}>{words}</p>}
    </div>
  )
}
