import { One } from "one"
import { useSyncExternalStore } from "react"
import { readPref, writePref } from "../session/storage.ts"

// On unless turned off; kept on this device. The phone's own haptics setting still applies.
let on = readPref("haptics") !== "0"
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))

export const setHaptics = (next: boolean) => {
  on = next
  writePref("haptics", next ? null : "0")
  listeners.forEach((l) => l())
}
/** Whether haptics are on, for the setting's switch. */
export const useHaptics = (): boolean => useSyncExternalStore(subscribe, () => on)

/** Two this close together, in ms, are the same press. */
const SAME = 30
let last = 0

/** A tick when a choice changes (once per step, not per move), or an outcome. Native only, so never the only signal. */
export const haptic = (kind: "select" | "success" | "warning") => {
  // One press, one buzz: what it did says more than that it was pressed.
  if (!on || (kind === "select" && Date.now() - last < SAME)) return
  last = Date.now()
  if (process.env.ONE_PLATFORM === "web") {
    // Nothing buzzes here; the browser tests listen.
    ;(globalThis as { nawahHaptics?: Array<string> }).nawahHaptics?.push(kind)
    return
  }
  if (kind === "select") One.Haptics.selection()
  else One.Haptics.notification(kind)
}
