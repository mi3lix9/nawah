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

/** A tick when a choice changes (once per step, not per move), or an outcome. Native only, so never the only signal. */
export const haptic = (kind: "select" | "success" | "warning") => {
  if (!on || process.env.ONE_PLATFORM === "web") return
  if (kind === "select") One.Haptics.selection()
  else One.Haptics.notification(kind)
}
