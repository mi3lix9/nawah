import { useEffect } from "react"

/** Escape calls `f`. */
export const useEscape = (f: () => void) =>
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && f()
    addEventListener("keydown", key)
    return () => removeEventListener("keydown", key)
  }, [f])
