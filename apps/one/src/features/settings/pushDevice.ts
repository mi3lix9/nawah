// Notifications on this phone. They need a build with Firebase in it (One's `notifications: { push: true }` and the server
// owner's google-services.json); in any other build `permission` says `unsupported`.
import type { NewPushDevice, PushServer } from "@nawah/contracts"
import { One } from "one"

/** `unsupported`: this app or browser can't get any. */
export type Permission = "unsupported" | "ask" | "granted" | "refused"

const words = (status: string): Permission =>
  status === "granted" ? "granted" : status === "denied" ? "refused" : "ask"
const able = () => One.Notifications?.isPushAvailable?.() === true

export const permission = async (): Promise<Permission> =>
  able() ? words((await One.Notifications.getPermissions()).status) : "unsupported"

export const askPermission = async (): Promise<Permission> =>
  able() ? words((await One.Notifications.requestPermissions()).status) : "unsupported"

/** Where the server reaches this device; null when it can't. */
export const address = async (server: PushServer): Promise<NewPushDevice | null> =>
  able() && server.android && process.env.ONE_PLATFORM === "android"
    ? { _tag: "android", token: (await One.Notifications.getDevicePushToken()).data }
    : null

/** Opens this app's page in the phone's settings; null where there is no such page (a browser). */
export const openDeviceSettings: (() => void) | null = () => void One.openSettings()

/** A pressed notification: the app opens where it was. */
export const onOpened = () => () => {}
