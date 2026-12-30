// Notifications in the browser (native: push.ts): web push with the server's key (specs/bot-summaries/PUSH.md) and the
// service worker in public/push-sw.web.js, which shows them. Safari on iPhone has it only for an installed app.
import { dirOf, locale } from "@nawah/ui/i18n"
import type { Session } from "../session/session.ts"
import type { PushAnswer, PushRead, PushState, PushTo } from "./push.ts"

const supported = () => "Notification" in globalThis && "serviceWorker" in navigator && "PushManager" in globalThis

export const pushState = (): PushState =>
  !supported()
    ? "none"
    : Notification.permission === "granted"
      ? "on"
      : Notification.permission === "denied"
        ? "blocked"
        : "ask"

export const pushWorks = true

/** The browser says it at once, every time (natively it has to be asked: push.ts). */
export const lookAtPush = (): Promise<void> => Promise.resolve()

const PATIENCE_MS = 20_000

const webKey = (session: Session) => session.call("push.server", {}).then((s) => s.webKey)

export const canPush = (session: Session): Promise<boolean> =>
  supported()
    ? webKey(session).then(
        (key) => key !== null,
        () => false,
      )
    : Promise.resolve(false)

const bytes = (base64url: string) =>
  Uint8Array.from(atob(base64url.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))
const same = (a: ArrayBuffer | null, b: Uint8Array) => {
  const x = a && new Uint8Array(a)
  return x !== null && x.length === b.length && x.every((v, i) => v === b[i])
}

/** Counts the sign-outs: a sign-up that was still under way must not outlive one. */
let drops = 0

const unsubscribe = async () => {
  const worker = await navigator.serviceWorker.getRegistration()
  await (await worker?.pushManager.getSubscription())?.unsubscribe()
}

export const dropPush = (): void => {
  drops++
  if (supported()) void unsubscribe().catch(() => {})
}

/** This browser's address at its push service, told to the server. */
const signUp = async (session: Session) => {
  const before = drops
  const key = await webKey(session)
  if (key === null) throw new Error("this server sends no notifications")
  await navigator.serviceWorker.register(`/push-sw.web.js?lang=${locale()}&dir=${dirOf(locale())}`)
  const { pushManager } = await navigator.serviceWorker.ready
  const applicationServerKey = bytes(key)
  // An address made for another server's key can't be used, and blocks a new one.
  const old = await pushManager.getSubscription()
  if (old && !same(old.options.applicationServerKey, applicationServerKey)) await old.unsubscribe()
  const { endpoint, keys } = (
    await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })
  ).toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } }
  if (drops !== before) {
    await unsubscribe()
    throw new Error("signed out meanwhile")
  }
  await session.call("push.register", {
    device: { _tag: "web", endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } },
  })
}

export const turnOnPush = async (session: Session): Promise<PushAnswer> => {
  const answer = await Notification.requestPermission()
  if (answer === "denied") return "blocked"
  if (answer !== "granted") return "later"
  // The browser's push service can stay silent for good (a network that blocks it): the person gets an answer.
  const patience = new Promise<never>((_, no) => setTimeout(() => no(new Error("no answer")), PATIENCE_MS))
  return Promise.race([signUp(session), patience]).then(
    () => "on" as const,
    () => "failed" as const,
  )
}

export const keepPush = (session: Session): void => {
  if (pushState() === "on") void signUp(session).catch(() => {})
}

// Natively, what I read is taken off the screen. A browser's service worker shows nothing while the app is in front.
export const onPushArrived =
  (_read: PushRead): (() => void) =>
  () => {}
export const clearPush = (_read: PushRead): Promise<void> => Promise.resolve()

export const onPushOpened = (open: (to: PushTo) => void): (() => void) => {
  if (!("serviceWorker" in navigator)) return () => {}
  const heard = (e: MessageEvent) => {
    const path = (e.data as { nawahOpen?: unknown } | null)?.nawahOpen
    if (typeof path === "string" && path.startsWith("/")) open({ path })
  }
  navigator.serviceWorker.addEventListener("message", heard)
  return () => navigator.serviceWorker.removeEventListener("message", heard)
}
