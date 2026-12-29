import { One } from "one"
import { useEffect, useState } from "react"

/** For what opens while the keyboard is up already. A pane listens all the time. */
let last = false

/**
 * Android: the keyboard is up, over the system's bar. The window ends at it, so nothing has to stay clear of that bar.
 * Elsewhere the keyboard covers the window, and this stays false.
 */
export const useKeyboardUp = (): boolean => {
  const [up, setUp] = useState(last)
  useEffect(() => {
    if (process.env.ONE_PLATFORM !== "android") return
    const ends = [
      One.Keyboard.onEvent("keyboardDidShow", () => setUp((last = true))),
      One.Keyboard.onEvent("keyboardDidHide", () => setUp((last = false))),
    ]
    return () => ends.forEach((end) => end())
  }, [])
  return up
}
