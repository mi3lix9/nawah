// Bot settings save each change at once. Every save answers with the whole Bot, and an older server takes only whole
// ones, so two saves in flight would put each other's old values back. This sends one Bot's changes one after the
// other, each built on the Bot the server last answered with, while the screen shows them all. A Bot's settings in one
// Group are saved the same way, in a line of their own.
import type { Bot } from "@nawah/contracts"

/** A change, or how to make it from the saved thing as it is by then (for one key of a nested setting). */
export type Patch<A> = Partial<A> | ((now: A) => Partial<A>)
export type BotPatch = Patch<Bot>

/** Shown at once. Resolves when saved; rejects when not, with this change (only) taken back. */
export type Save<A> = (
  patch: Patch<A>,
  /** Another call that answers with the whole thing (a Bot's photo), in the same line. */
  send?: () => Promise<A>,
) => Promise<A>
export type SaveBot = Save<Bot>

export const makeSaver = <A extends object>(o: {
  /** What is on screen now. */
  readonly read: () => A
  readonly show: (next: A) => void
  /** Sends `patch`; `base` is what the server has, for the fields an older server always takes. */
  readonly send: (base: A, patch: Partial<A>) => Promise<A>
}): Save<A> => {
  let saved: A | null = null
  let waiting: ReadonlyArray<{ readonly patch: Patch<A> }> = []
  let tail: Promise<unknown> = Promise.resolve()

  const made = (now: A, patch: Patch<A>) => (typeof patch === "function" ? patch(now) : patch)
  const show = () => {
    if (saved) o.show(waiting.reduce((now: A, w) => ({ ...now, ...made(now, w.patch) }), saved))
  }

  return (patch, send) => {
    // Nothing on its way: what the screen shows is what the server has.
    if (waiting.length === 0) saved = o.read()
    const mine = { patch }
    waiting = [...waiting, mine]
    show()
    const run = async () => {
      const base = saved!
      try {
        const next = await (send ? send() : o.send(base, made(base, patch)))
        saved = next
        return next
      } finally {
        waiting = waiting.filter((w) => w !== mine)
        show()
      }
    }
    const done = tail.then(run)
    tail = done.catch(() => {})
    return done
  }
}
