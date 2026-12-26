// Notifications (specs/bot-summaries/PUSH.md): my settings and devices, kept for the whole app, and this device's own part
// (./pushDevice.ts). A server from before them, or one without keys, has none.
import type { PushDevice, PushServer, PushSettings } from "@nawah/contracts"
import { useEffect, useSyncExternalStore } from "react"
import { useSession, useSessionState } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { address, onOpened, type Permission, permission } from "./pushDevice" // no extension: the platform file wins

export interface Push {
  readonly server: PushServer
  readonly settings: PushSettings
  readonly devices: ReadonlyArray<PushDevice>
}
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
    if (server.webKey === null && !server.android) return set(session, "none")
    const [settings, devices] = await Promise.all([session.call("push.settings", {}), session.call("push.devices", {})])
    set(session, { server, settings, devices })
  } catch (e) {
    if ((e as { _tag?: string })._tag === "ServerOutdated") set(session, "none")
    else if (typeof of(session) === "string") set(session, "failed")
  }
}

/** This device's permission; null until it was asked for. */
let here: Permission | null = null
export const checkHere = async () => {
  here = await permission().catch(() => "unsupported" as const)
  for (const l of listeners) l()
  return here
}
export const useHere = () =>
  useSyncExternalStore(
    subscribe,
    () => here,
    () => null,
  )

/** This device gets them from now on; false when the browser or phone won't. */
export const registerHere = async (session: Session): Promise<boolean> => {
  const push = of(session)
  if (typeof push === "string") return false
  const device = await address(push.server).catch(() => null)
  if (!device) return false
  const mine = await session.call("push.register", { device })
  const now = of(session)
  if (typeof now !== "string") set(session, { ...now, devices: [mine, ...now.devices.filter((d) => !d.current)] })
  return true
}

/** One of my settings; it shows at once and goes back when it didn't save. */
export const savePush = async (session: Session, patch: Partial<PushSettings>) => {
  const before = of(session)
  if (typeof before === "string") return
  set(session, { ...before, settings: { ...before.settings, ...patch } })
  const settled = (settings: PushSettings) => {
    const now = of(session)
    if (typeof now !== "string") set(session, { ...now, settings })
  }
  await session.call("push.setSettings", { patch }).then(settled, (e: Error) => {
    settled(before.settings)
    throw e
  })
}

export const stopDevice = async (session: Session, id: PushDevice["id"]) => {
  await session.call("push.remove", { id })
  const now = of(session)
  if (typeof now !== "string") set(session, { ...now, devices: now.devices.filter((d) => d.id !== id) })
}

export const usePush = (): PushState => {
  const session = useSession()
  return useSyncExternalStore(subscribe, () => of(session))
}

/** Runs while I'm signed in: loads my settings, tells the server where this device is at every start, and opens what a
 *  pressed notification is about. */
export const PushAgent = () => {
  const session = useSession()
  const online = useSessionState().connection === "online"
  useEffect(() => {
    if (!online) return
    void loadPush(session).then(async () => {
      if ((await checkHere()) === "granted") await registerHere(session).catch(() => false)
    })
  }, [session, online])
  useEffect(() => onOpened(), [])
  return null
}
