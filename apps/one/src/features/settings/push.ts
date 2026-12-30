// Notifications (specs/bot-summaries/PUSH.md): my settings and devices, kept for the whole app, and this device (app/push).
// A server from before them, or one without keys, has none.
import type { PushDevice, PushServer, PushSettings } from "@nawah/contracts"
import { useEffect, useSyncExternalStore } from "react"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { saveInTurn } from "../../session/saveInTurn.ts"
import type { Session } from "../../session/session.ts"
import {
  dropPush,
  lookAtPush,
  type PushAnswer,
  type PushState as PushHere,
  pushState,
  turnOnPush,
} from "../../app/push" // no extension: the platform file wins
import { setUi, useUi } from "../../app/ui.ts"

export interface Push {
  readonly server: PushServer
  readonly settings: PushSettings
  readonly devices: ReadonlyArray<PushDevice>
}
export type { PushHere }
/** `none`: this server sends no notifications. */
export type PushState = Push | "loading" | "failed" | "none"

let state: { readonly session: Session | null; readonly push: PushState } = { session: null, push: "loading" }
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))
const set = (session: Session, push: PushState) => {
  state = { session, push }
  for (const l of listeners) l()
}
const of = (session: Session): PushState => (state.session === session ? state.push : "loading")

export const loadPush = async (session: Session) => {
  try {
    const server = await session.call("push.server", {})
    if (server.webKey === null && !server.android && !server.ios && server.relay === null) return set(session, "none")
    const [settings, devices] = await Promise.all([
      session.call("push.settings", {}),
      session.call("push.devices", { ios: true }),
    ])
    set(session, { server, settings, devices })
  } catch (e) {
    if ((e as { _tag?: string })._tag === "ServerOutdated") set(session, "none")
    else if (typeof of(session) === "string") set(session, "failed")
  }
}

/** This device: `ask`: not turned on here, by me at least; `none`: it can't get any. */
export const useHere = (): PushHere => {
  const now = useSyncExternalStore(subscribe, pushState, () => "none" as const)
  const me: string | undefined = useSessionState().store.me?.person.id
  const mine = useUi((u) => u.pushFor !== null && u.pushFor === me)
  return now === "on" && !mine ? "ask" : now
}

/** The browser's or the phone's own settings may have changed it. */
export const checkHere = () => {
  const tell = () => {
    for (const l of listeners) l()
  }
  tell()
  void lookAtPush().then(tell)
}

/** Asks the browser or the phone, and signs this device up for me. */
export const turnOnHere = async (session: Session): Promise<PushAnswer> => {
  const said = await turnOnPush(session)
  if (said === "on") {
    setUi({ pushFor: session.getState().store.me?.person.id ?? null })
    await loadPush(session)
  }
  checkHere()
  return said
}

/** This device gets no more of them, until I turn them on here again. */
export const turnOffHere = async (session: Session) => {
  const push = of(session)
  const here = typeof push === "string" ? undefined : push.devices.find((d) => d.current)
  if (here) await stopDevice(session, here.id)
  dropPush()
  setUi({ pushFor: null })
}

/** One of my settings; the other may be on its way too, and its answer says nothing about this one. */
export const savePush = (session: Session, key: keyof PushSettings, on: boolean) =>
  saveInTurn<boolean>(
    {
      key: `push:${key}`,
      read: () => {
        const push = of(session)
        return typeof push === "string" ? undefined : push.settings[key]
      },
      write: (value) => {
        const push = of(session)
        if (typeof push !== "string") set(session, { ...push, settings: { ...push.settings, [key]: value } })
      },
      subscribe,
    },
    () => on,
    (value) => session.call("push.setSettings", { patch: { [key]: value } }).then((x) => x[key]),
  )

export const stopDevice = async (session: Session, id: PushDevice["id"]) => {
  await session.call("push.remove", { id })
  const now = of(session)
  if (typeof now !== "string") set(session, { ...now, devices: now.devices.filter((d) => d.id !== id) })
}

export const usePush = (): PushState => {
  const session = useSession()
  return useSyncExternalStore(subscribe, () => of(session))
}

/** Loads my settings while I'm signed in. This device's address is kept by features/onboarding/usePush.ts. */
export const PushAgent = () => {
  const session = useSession()
  const online = useSessionState().connection === "online"
  useEffect(() => {
    if (online) void loadPush(session)
  }, [session, online])
  return null
}
