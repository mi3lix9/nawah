// Bot settings save each change at once. `bots.update` always carries the name, reply rule, permissions and model, and
// answers with the whole Bot, so two saves in flight would put each other's old values back. This sends one Bot's
// changes one after the other, each built on the Bot the server last answered with, while the screen shows them all.
import type { Bot } from "@nawah/contracts"

/** A change, or how to make it from the Bot as it is by then (for one key of a nested setting). */
export type BotPatch = Partial<Bot> | ((bot: Bot) => Partial<Bot>)

/** Shown at once. Resolves when saved; rejects when not, with this change (only) taken back. */
export type SaveBot = (
  patch: BotPatch,
  /** Another call that answers with the Bot (its photo), in the same line. */
  send?: () => Promise<Bot>,
) => Promise<Bot>

export const makeBotSaver = (o: {
  /** The Bot on screen now. */
  readonly read: () => Bot
  readonly show: (bot: Bot) => void
  /** Sends `patch`; `base` is the Bot as the server has it, for the fields a call always takes. */
  readonly send: (base: Bot, patch: Partial<Bot>) => Promise<Bot>
}): SaveBot => {
  let saved: Bot | null = null
  let waiting: ReadonlyArray<{ readonly patch: BotPatch }> = []
  let tail: Promise<unknown> = Promise.resolve()

  const made = (bot: Bot, patch: BotPatch) => (typeof patch === "function" ? patch(bot) : patch)
  const show = () => {
    if (saved) o.show(waiting.reduce((bot: Bot, w) => ({ ...bot, ...made(bot, w.patch) }), saved))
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
