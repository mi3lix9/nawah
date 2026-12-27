import { One } from "one"
import { useEffect, useState } from "react"

/**
 * Android: the keyboard is up, over the system's bar. The window ends at it, so nothing has to stay clear of that bar.
 * Elsewhere the keyboard covers the window, and this stays false.
 */
export const useKeyboardUp = (): boolean => {
  const [up, setUp] = useState(false)
  useEffect(() => {
    if (process.env.ONE_PLATFORM !== "android") return
    const ends = [
      One.Keyboard.onEvent("keyboardDidShow", () => setUp(true)),
      One.Keyboard.onEvent("keyboardDidHide", () => setUp(false)),
    ]
    return () => ends.forEach((end) => end())
  }, [])
  return up
}
