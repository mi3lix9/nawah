// Notifications in this browser: a push subscription with the server's key, and the worker that shows them (public/push-worker.js).
import type { NewPushDevice, PushServer } from "@nawah/contracts"
import { locale } from "@nawah/ui/i18n"
import { navigate } from "../../app/nav.ts"
import type { Permission } from "./pushDevice.ts"

const able = () => "Notification" in window && "serviceWorker" in navigator && "PushManager" in window
const words = (p: NotificationPermission): Permission =>
  p === "granted" ? "granted" : p === "denied" ? "refused" : "ask"

export const permission = async (): Promise<Permission> => (able() ? words(Notification.permission) : "unsupported")
export const askPermission = async (): Promise<Permission> =>
  able() ? words(await Notification.requestPermission()) : "unsupported"

const bytes = (base64url: string) =>
  Uint8Array.from(atob(base64url.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0))
const same = (a: ArrayBuffer | null, b: Uint8Array) =>
  a !== null && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i])

export const address = async (server: PushServer): Promise<NewPushDevice | null> => {
  if (!able() || server.webKey === null) return null
  await navigator.serviceWorker.register(`/push-worker.js?lang=${locale()}`)
  const { pushManager } = await navigator.serviceWorker.ready
  const key = bytes(server.webKey)
  let subscription = await pushManager.getSubscription()
  // The server has a new key: a subscription with the old one gets nothing.
  if (subscription && !same(subscription.options.applicationServerKey, key)) {
    await subscription.unsubscribe()
    subscription = null
  }
  subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  const { endpoint, keys } = subscription.toJSON()
  return endpoint && keys?.["p256dh"] && keys["auth"]
    ? { _tag: "web", endpoint, keys: { p256dh: keys["p256dh"], auth: keys["auth"] } }
    : null
}

export const openDeviceSettings: (() => void) | null = null

export const onOpened = () => {
  if (!("serviceWorker" in navigator)) return () => {}
  const open = (e: MessageEvent) => {
    const href = (e.data as { nawahOpen?: unknown } | null)?.nawahOpen
    if (typeof href === "string" && href.startsWith("/")) void navigate(href)
  }
  navigator.serviceWorker.addEventListener("message", open)
  return () => navigator.serviceWorker.removeEventListener("message", open)
}
