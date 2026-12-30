// Whether anybody can see it: the app (the page's `visibilityState` on the web, the foreground on native), and the pane
// something is drawn in, which may lie under another one.
import { One } from "one"
import { createContext, useContext, useSyncExternalStore } from "react"

/** "inactive" (iOS, under the notification center) and "unknown" still count: the app is on screen or can't tell. */
export const isVisible = (): boolean => One.AppState.current() !== "background"

export const onVisible = (l: () => void) => One.AppState.subscribe(l)

/** A pane is open and not under another: the shell says it of each (Pane.tsx). */
export const OnScreen = createContext(true)

/** Somebody can see it: only then is what it shows read. */
export const useVisible = (): boolean => {
  const app = useSyncExternalStore(onVisible, isVisible)
  return useContext(OnScreen) && app
}
