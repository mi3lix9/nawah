// Saving one thing several times in a row: a name, a switch, a list, the order of a list. Each change shows at once. The
// server hears of them one after another, each built on what was sent before it. One that fails shows again what the server
// has, unless something newer was asked for: then the newer one carries it. What another device changes meanwhile stays.
import type { Store } from "@nawah/client"
import { t } from "../i18n.ts"
import { onForgetAccount } from "./account.ts"
import { inOrder } from "./inOrder.ts"
import type { Session } from "./session.ts"

/** `undefined`: what it is about is gone. */
type Change<V> = (value: V) => V | undefined

export interface Thing<V> {
  readonly key: string
  /** Things whose answers tell of each other wait for each other too. */
  readonly queue?: string
  /** Sent also when the server has it already: asking says more than the value. */
  readonly always?: boolean
  readonly read: () => V | undefined
  readonly write: (value: V) => void
  readonly subscribe: (listener: () => void) => () => void
}

interface Line<V> {
  /** What the server has, as far as this device knows. */
  server: V | undefined
  shown: V | undefined
  showing: boolean
  /** Asked for and not answered yet, the oldest first. */
  waiting: ReadonlyArray<{ change: Change<V> }>
  stop: () => void
}

/** The thing was deleted before the change reached it. */
export class Gone extends Error {}

const lines = new Map<string, Line<any>>()
onForgetAccount(() => {
  for (const l of lines.values()) l.stop()
  lines.clear()
})

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

const show = <V>(thing: Thing<V>, line: Line<V>) => {
  if (line.server === undefined) return
  const next = line.waiting.reduce((v, w) => w.change(v) ?? v, line.server)
  line.shown = next
  if (same(next, thing.read())) return
  line.showing = true
  thing.write(next)
  line.showing = false
  // It may have nowhere to show any more: a chat I left meanwhile.
  line.shown = thing.read()
}

const lineOf = <V>(thing: Thing<V>): Line<V> => {
  const known = lines.get(thing.key) as Line<V> | undefined
  if (known) return known
  const now = thing.read()
  const line: Line<V> = { server: now, shown: now, showing: false, waiting: [], stop: () => {} }
  line.stop = thing.subscribe(() => {
    const seen = thing.read()
    if (line.showing || same(seen, line.shown)) return
    // Not from here: the server's word, or another device's. Mine goes on top of it again.
    line.server = seen
    line.shown = seen
    show(thing, line)
  })
  lines.set(thing.key, line)
  return line
}

/**
 * True once it is saved; false when it failed but something newer carries it. Rejects when it failed and nothing does, or
 * (`Gone`) when what it is about was deleted. `send` answers with what the server has now.
 */
export const saveInTurn = <V>(thing: Thing<V>, change: Change<V>, send: (value: V) => Promise<V>): Promise<boolean> => {
  const line = lineOf(thing)
  const mine = { change }
  line.waiting = [...line.waiting, mine]
  show(thing, line)
  const settle = () => {
    line.waiting = line.waiting.filter((w) => w !== mine)
  }
  return inOrder(thing.queue ?? thing.key, async () => {
    try {
      const next = line.server === undefined ? undefined : mine.change(line.server)
      if (next === undefined) throw new Gone(t("set.gone"))
      if (thing.always || !same(next, line.server)) line.server = await send(next)
      settle()
      return true
    } catch (e) {
      settle()
      const newer = line.waiting[0]
      if (e instanceof Gone || !newer) throw e
      const [first, then] = [mine.change, newer.change]
      newer.change = (v) => then(first(v) ?? v)
      return false
    } finally {
      show(thing, line)
      if (line.waiting.length === 0) {
        line.stop()
        if (lines.get(thing.key) === line) lines.delete(thing.key)
      }
    }
  })
}

/** Something in the account's store. */
export const inStore = <V>(
  session: Pick<Session, "getState" | "update" | "subscribe">,
  key: string,
  read: (store: Store) => V | undefined,
  write: (store: Store, value: V) => Store,
  queue?: string,
): Thing<V> => ({
  key,
  ...(queue ? { queue } : {}),
  read: () => read(session.getState().store),
  write: (value) => session.update((s) => write(s, value)),
  subscribe: session.subscribe,
})
