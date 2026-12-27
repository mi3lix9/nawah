// What waits behind an Undo. It lives here, not on the page it was asked on, and knows only its own change: the screen shows
// it at once, also when a list loads again meanwhile; the server hears of it when Undo can't be pressed any more; doing the
// opposite before that calls it off.
import type { Store } from "@nawah/client"
import { useSyncExternalStore } from "react"
import { t } from "../i18n.ts"
import { toasts } from "../ui/toasts.ts"
import { onForgetAccount } from "./account.ts"
import type { Session } from "./session.ts"

export interface Change {
  /** What it is about: "contact:p_1". */
  readonly key: string
  readonly text: string
  /** The store as if it had happened; the same store when it already looks so. */
  readonly hide?: (store: Store) => Store
  /** The store as if it had not. */
  readonly show?: (store: Store) => Store
  /** Tells the server, about its state then. */
  readonly send: () => Promise<unknown>
}
interface Pending extends Change {
  readonly session: Pick<Session, "getState" | "update" | "subscribe">
  readonly stop: () => void
  notice: number
  sending: Promise<unknown> | null
}

const pending = new Map<string, Pending>()
let keys: ReadonlySet<string> = new Set()
const listeners = new Set<() => void>()
const publish = () => {
  keys = new Set(pending.keys())
  for (const l of listeners) l()
}
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))

/** What waits now, by its key: for lists that aren't in the store. */
export const useHeld = () =>
  useSyncExternalStore(
    subscribe,
    () => keys,
    () => keys,
  )

const end = (p: Pending) => {
  if (pending.get(p.key) !== p) return false
  p.stop()
  pending.delete(p.key)
  publish()
  return true
}
const takeBack = (p: Pending) => {
  if (end(p) && p.show) p.session.update(p.show)
}
const send = (p: Pending) => {
  if (pending.get(p.key) !== p) return
  return (p.sending ??= p.send().then(
    () => void end(p),
    (e: Error) => {
      takeBack(p)
      toasts.show(e.message)
    },
  ))
}

export const hold = (session: Pending["session"], change: Change) => {
  if (pending.has(change.key)) return
  const keep = () => {
    const now = session.getState().store
    const next = change.hide?.(now) ?? now
    if (next !== now) session.update(() => next)
  }
  keep()
  const p: Pending = { ...change, session, stop: session.subscribe(keep), notice: 0, sending: null }
  pending.set(change.key, p)
  publish()
  p.notice = toasts.hold(change.text, t("con.undo"), { commit: () => send(p), undo: () => takeBack(p) })
}

/** The opposite is about to be asked for: it never happens. One already on its way ends first. */
export const callOff = async (key: string): Promise<void> => {
  const p = pending.get(key)
  if (!p) return
  if (p.sending) return void (await p.sending)
  takeBack(p)
  toasts.close(p.notice)
}

/** It has happened already, by another change: there is nothing left to send or to undo. */
export const done = (key: string) => {
  const p = pending.get(key)
  if (p && end(p)) toasts.close(p.notice)
}

onForgetAccount(() => {
  for (const p of pending.values()) p.stop()
  pending.clear()
  publish()
})
