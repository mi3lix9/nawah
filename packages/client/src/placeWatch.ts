import type { PlaceEventKind } from "@nawah/contracts"

// Inside or outside my places, from a position fix (specs/status-rules/SPEC.md, part B). Pure, so the phone's
// PlaceWatcher (apps/one/src/features/statusRules) only glues One.Location to it. The pins never leave the phone.

/** A place's pin, kept only on the phone that made it (One.Storage "nawah.places"). */
export interface PlacePin {
  readonly latitude: number
  readonly longitude: number
  /** Meters. */
  readonly radius: number
}

/** placeId → pin. */
export type PlacePins = Readonly<Record<string, PlacePin>>
/** placeId → inside, as last reported from this phone. A place missing from it is unknown. */
export type PlaceInside = Readonly<Record<string, boolean>>

export interface Fix {
  readonly latitude: number
  readonly longitude: number
  /** Meters. */
  readonly accuracy: number
  readonly timestamp: number
}

export interface PlaceEvent {
  readonly placeId: string
  readonly kind: PlaceEventKind
  readonly at: number
}

/** Leaving needs this much past the radius, so a fix wobbling on the edge doesn't flip in and out. */
export const LEAVE_MARGIN_M = 50
/** A fix less accurate than this decides nothing. */
export const MAX_ACCURACY_M = 150

/** Meters between two points (haversine). */
export const distanceM = (
  a: { readonly latitude: number; readonly longitude: number },
  b: { readonly latitude: number; readonly longitude: number },
): number => {
  const rad = (d: number) => (d * Math.PI) / 180
  const dLat = rad(b.latitude - a.latitude)
  const dLon = rad(b.longitude - a.longitude)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** One change, if it is one. Leaving a place this phone never saw me in sends nothing (it'd start a commute). */
export const placeChange = (
  state: PlaceInside,
  placeId: string,
  inside: boolean,
  at: number,
): { state: PlaceInside; event: PlaceEvent | null } => {
  const prev = state[placeId]
  if (prev === inside) return { state, event: null }
  const next = { ...state, [placeId]: inside }
  if (prev === undefined && !inside) return { state: next, event: null }
  return { state: next, event: { placeId, kind: inside ? "arrived" : "left", at } }
}

/**
 * What a fix changes for the watched places: inside within the radius, outside past radius + LEAVE_MARGIN_M, the
 * same as before in between. A fix worse than MAX_ACCURACY_M changes nothing.
 */
export const decide = (
  state: PlaceInside,
  fix: Fix,
  pins: PlacePins,
  watched: ReadonlyArray<string>,
): { state: PlaceInside; events: Array<PlaceEvent> } => {
  if (!(fix.accuracy <= MAX_ACCURACY_M)) return { state, events: [] }
  let next = state
  const events: Array<PlaceEvent> = []
  for (const placeId of watched) {
    const pin = pins[placeId]
    if (!pin) continue
    const d = distanceM(fix, pin)
    const inside = d <= pin.radius ? true : d > pin.radius + LEAVE_MARGIN_M ? false : null
    if (inside === null) continue
    const r = placeChange(next, placeId, inside, fix.timestamp)
    next = r.state
    if (r.event) events.push(r.event)
  }
  return { state: next, events }
}

/** Parses stored pins, dropping anything malformed. */
export const parsePins = (raw: string | null): Record<string, PlacePin> => {
  if (!raw) return {}
  try {
    const out: Record<string, PlacePin> = {}
    for (const [id, p] of Object.entries(JSON.parse(raw) as Record<string, Partial<PlacePin>>))
      if (typeof p?.latitude === "number" && typeof p.longitude === "number" && typeof p.radius === "number")
        out[id] = { latitude: p.latitude, longitude: p.longitude, radius: p.radius }
    return out
  } catch {
    return {}
  }
}

export const parseInside = (raw: string | null): Record<string, boolean> => {
  if (!raw) return {}
  try {
    const o = JSON.parse(raw) as Record<string, unknown>
    return Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === "boolean")) as Record<string, boolean>
  } catch {
    return {}
  }
}
