// Notifications on this device. Native: none yet. Android's need the owner's Firebase project in the build
// (`native.app.notifications.push`), so the app never asks for a permission it can't use.
import type { Session } from "../session/session.ts"

/** `none`: this device or server can't. `ask`: nobody was asked yet. `blocked`: only the browser's settings change it. */
export type PushState = "none" | "ask" | "on" | "blocked"
export type PushAnswer = "on" | "blocked" | "later" | "failed"

export const pushState = (): PushState => "none"
/** Whether this server can send to this device. */
export const canPush = (_session: Session): Promise<boolean> => Promise.resolve(false)
/** Asks the person, and signs this device up. */
export const turnOnPush = (_session: Session): Promise<PushAnswer> => Promise.resolve("failed")
/** At every start of someone who turned them on here: the server learns this device's address again (it can change, and
 *  belongs to the session). */
export const keepPush = (_session: Session): void => {}
/** Nobody is signed in here any more: this device stops showing their messages, also when the server can't be told. */
export const dropPush = (): void => {}
/** A notification was pressed while the app is open: `open` gets the address of its chat. Returns how to stop. */
export const onPushOpened =
  (_open: (path: string) => void): (() => void) =>
  () => {}
