// Whether anybody can see the app: the page's `visibilityState` on the web, the app in the foreground on native.
import { One } from "one"
import { useSyncExternalStore } from "react"

/** "inactive" (iOS, under the notification center) and "unknown" still count: the app is on screen or can't tell. */
export const isVisible = (): boolean => One.AppState.current() !== "background"

const subscribe = (l: () => void) => One.AppState.subscribe(l)

export const useVisible = (): boolean => useSyncExternalStore(subscribe, isVisible)
