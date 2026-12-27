// The toasts on screen and what waits behind them: no view, so a screen that closes takes nothing with it.

export interface ToastAction {
  readonly label: string
  readonly onClick: () => void
}
export interface ToastEntry {
  readonly id: number
  readonly text: string
  readonly action?: ToastAction
}
/** The real call, held until the toast goes; Undo drops it. */
export interface Held {
  readonly commit: () => unknown
  readonly undo?: () => void
}

/** How long a toast stays, and how long Undo can be pressed. */
export const TOAST_MS = 6000

export interface Clock {
  readonly now: () => number
  /** Runs `f` after `ms`; returns how to stop it. */
  readonly after: (ms: number, f: () => void) => () => void
}
const real: Clock = {
  now: () => Date.now(),
  after: (ms, f) => {
    const id = setTimeout(f, ms)
    return () => clearTimeout(id)
  },
}

interface Live {
  readonly entry: ToastEntry
  readonly held?: Held
  /** Time left while paused; null for a toast that stays until it is closed. */
  left: number | null
  since: number
  stop: (() => void) | null
}

export const makeToasts = (clock: Clock = real) => {
  let live: ReadonlyArray<Live> = []
  let shown: ReadonlyArray<ToastEntry> = []
  let id = 0
  let paused = false
  const listeners = new Set<() => void>()
  const publish = () => {
    shown = live.map((t) => t.entry)
    for (const f of listeners) f()
  }

  const start = (t: Live) => {
    if (paused || t.left === null) return
    t.since = clock.now()
    t.stop = clock.after(t.left, () => close(t.entry.id))
  }
  const drop = (n: number) => {
    const t = live.find((x) => x.entry.id === n)
    t?.stop?.()
    live = live.filter((x) => x !== t)
    if (t) publish()
    return t
  }
  /** It leaves the screen, and what waited behind it happens. */
  const close = (n: number) => drop(n)?.held?.commit()

  /** The plain notes go: another comes, or a question whose buttons they would cover. One with a button stays. */
  const clear = () => {
    for (const t of live) if (!t.held && !t.entry.action) drop(t.entry.id)
  }

  const add = (entry: Omit<ToastEntry, "id">, left: number | null, held?: Held) => {
    clear()
    const t: Live = { entry: { ...entry, id: ++id }, ...(held ? { held } : {}), left, since: 0, stop: null }
    live = [...live, t]
    start(t)
    publish()
    return t.entry.id
  }

  return {
    subscribe: (f: () => void) => {
      listeners.add(f)
      return () => void listeners.delete(f)
    },
    shown: () => shown,
    close,
    clear,
    show: (text: string, action?: ToastAction) => add(action ? { text, action } : { text }, action ? null : TOAST_MS),
    hold: (text: string, label: string, held: Held) => {
      const n: number = add(
        {
          text,
          action: {
            label,
            onClick: () => {
              if (drop(n)) held.undo?.()
            },
          },
        },
        TOAST_MS,
        held,
      )
      return n
    },
    /** Reading or reaching for one stops the clock of all. */
    pause: (on: boolean) => {
      if (paused === on) return
      paused = on
      for (const t of live) {
        if (!on) start(t)
        else if (t.stop && t.left !== null) {
          t.stop()
          t.stop = null
          t.left = Math.max(1000, t.left - (clock.now() - t.since))
        }
      }
    },
    /** The app is going away, or the account is: everything that waits happens now. Resolves once all of it has
     *  ended, well or not. */
    flush: () => Promise.allSettled(live.filter((t) => t.held).map(async (t) => drop(t.entry.id)?.held?.commit())),
    /** The account is gone already: what waited was its own, and must not reach the next one. */
    forget: () => {
      for (const t of live) if (t.held) drop(t.entry.id)
    },
  }
}

/** The app's own. */
export const toasts = makeToasts()
