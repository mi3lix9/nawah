// My computers and Bots, in the store.
import type { Session } from "../../session/session.ts"

/** Loads my computers and Bots (and their status) into the store. */
export const loadMePage = (session: Session) =>
  Promise.all([session.call("connectors.list", {}), session.call("bots.list", {})]).then(([connectors, bots]) =>
    session.update((s) => ({
      ...s,
      connectors,
      bots,
      botStatus: { ...s.botStatus, ...Object.fromEntries(bots.map((x) => [x.bot.id, x.status])) },
    })),
  )
