// PlaceWatcher (specs/status-rules part B): while I'm signed in and a place pinned on this phone is used by a rule
// that is on, it tells the server "arrived" or "left" (statusRules.placeEvent), and nothing else.
// Regions (iOS) where the platform has them; otherwise a background watchPosition decided in JS (Android in One
// 3.11). On start and on every return to the foreground it takes one fix and resyncs, which fixes missed events.
import { decide, type Fix, type PlaceEvent, placeChange, type PlacePin, watchedPlaceIds } from "@nawah/client"
import { One } from "one"
import { useEffect, useMemo } from "react"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { deviceId, readInside, usePins, writeInside } from "./pins.ts"

const REGION = "nawah.place."

/** Sends events in order; a failure is dropped, the next resync fixes it. */
const useSend = () => {
  const session = useSession()
  return (events: ReadonlyArray<PlaceEvent>) => {
    const id = deviceId()
    for (const e of events)
      void session
        .call("statusRules.placeEvent", { placeId: e.placeId as never, kind: e.kind, at: e.at as never, deviceId: id })
        .catch(() => undefined)
  }
}

const toFix = (p: { latitude: number; longitude: number; accuracy: number; timestamp: number }): Fix => ({
  latitude: p.latitude,
  longitude: p.longitude,
  accuracy: p.accuracy,
  timestamp: p.timestamp || Date.now(),
})

export const PlaceWatcher = () => {
  const { store } = useSessionState()
  const pins = usePins()
  const send = useSend()
  const watchedKey = watchedPlaceIds(store.statusRules)
    .filter((id) => pins[id])
    .sort()
    .join(",")
  const watched = useMemo(() => (watchedKey ? watchedKey.split(",") : []), [watchedKey])
  const pinKey = JSON.stringify(watched.map((id) => pins[id]))

  useEffect(() => {
    if (watched.length === 0 || !One.Location) return
    const status = One.Location.getPermissionStatus()
    if (status !== "whenInUse" && status !== "always") return
    const myPins = Object.fromEntries(watched.map((id) => [id, pins[id]!])) as Record<string, PlacePin>
    let stopped = false
    const apply = (fix: Fix) => {
      if (stopped) return
      const r = decide(readInside(), fix, myPins, watched)
      writeInside(r.state)
      send(r.events)
    }
    const resync = () =>
      void One.Location.getCurrentPosition()
        .then((p) => apply(toFix(p)))
        .catch(() => undefined)
    const regionEvent = (identifier: string, inside: boolean) => {
      const placeId = identifier.startsWith(REGION) ? identifier.slice(REGION.length) : null
      if (!placeId || !myPins[placeId]) return
      const r = placeChange(readInside(), placeId, inside, Date.now())
      writeInside(r.state)
      if (r.event) send([r.event])
    }

    let cleanup: Array<() => void> = []
    const watchInJs = () => {
      const stop = One.Location.watchPosition(
        (p) => apply(toFix(p)),
        () => undefined,
        { background: status === "always" },
      )
      cleanup.push(stop)
    }
    const regions = async () => {
      for (const id of watched) {
        const pin = myPins[id]!
        await One.Location.startMonitoring({
          identifier: REGION + id,
          center: { latitude: pin.latitude, longitude: pin.longitude },
          radius: pin.radius,
        })
      }
      // Regions of places no longer watched stop.
      for (const r of One.Location.monitoredRegions())
        if (r.identifier.startsWith(REGION) && !watched.includes(r.identifier.slice(REGION.length)))
          void One.Location.stopMonitoring(r.identifier)
      const enter = One.Location.addDidEnterRegionListener((r) => regionEvent(r.identifier, true))
      const exit = One.Location.addDidExitRegionListener((r) => regionEvent(r.identifier, false))
      cleanup.push(
        () => enter.remove(),
        () => exit.remove(),
      )
    }
    // iOS has regions; Android (One 3.11) doesn't yet, so it rejects and the JS watch takes over.
    const useRegions = process.env.ONE_PLATFORM === "ios"
    ;(useRegions ? regions() : Promise.reject(new Error("no regions"))).catch(() => {
      if (!stopped) watchInJs()
    })
    resync()
    const off = One.AppState.subscribe((s) => {
      if (s === "active") resync()
    })
    cleanup.push(off)
    return () => {
      stopped = true
      for (const f of cleanup) f()
      cleanup = []
    }
    // pinKey stands for the pins of the watched places.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [watched, pinKey])

  // Nothing watched: stop every region this app started.
  useEffect(() => {
    if (watched.length > 0 || !One.Location || process.env.ONE_PLATFORM !== "ios") return
    try {
      for (const r of One.Location.monitoredRegions())
        if (r.identifier.startsWith(REGION)) void One.Location.stopMonitoring(r.identifier)
    } catch {
      // no region monitoring here
    }
  }, [watched])
  return null
}
