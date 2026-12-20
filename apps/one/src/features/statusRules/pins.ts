// What only this phone knows about my places: their pins ("nawah.places"), where it last said I was
// ("nawah.placesInside"), and its device id ("nawah.deviceId"). None of it goes to the server but arrive / leave.
import { parseInside, parsePins, type PlaceInside, type PlacePin } from "@nawah/client"
import { useSyncExternalStore } from "react"
import { readPref, writePref } from "../../session/storage.ts"

/** Region monitoring and background location exist only in the phone apps. */
export const canPin = process.env.ONE_PLATFORM !== "web"

const listeners = new Set<() => void>()
let pins: Record<string, PlacePin> | null = null

export const readPins = (): Record<string, PlacePin> => (pins ??= parsePins(readPref("places")))

export const setPin = (placeId: string, pin: PlacePin | null) => {
  const next = { ...readPins() }
  if (pin) next[placeId] = pin
  else delete next[placeId]
  pins = next
  writePref("places", JSON.stringify(next))
  for (const f of listeners) f()
}

const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => listeners.delete(f)
}

/** The pins, re-rendering when one changes. */
export const usePins = () => useSyncExternalStore(subscribe, readPins, readPins)

export const readInside = (): PlaceInside => parseInside(readPref("placesInside"))
export const writeInside = (s: PlaceInside) => writePref("placesInside", JSON.stringify(s))

/** A random id for this phone, kept for good. */
export const deviceId = (): string => {
  const saved = readPref("deviceId")
  if (saved) return saved
  const id = `dev_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
  writePref("deviceId", id)
  return id
}
