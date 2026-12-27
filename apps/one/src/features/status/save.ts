// Saving my status. Its text and Do not disturb go to the server together, so a change of one is built on the last of both.
import { applyLive } from "@nawah/client"
import type { CustomStatus, Status } from "@nawah/contracts"
import { myStatus } from "../../app/select.ts"
import { onForgetAccount } from "../../session/account.ts"
import { inStore, saveInTurn } from "../../session/saveInTurn.ts"
import type { Session } from "../../session/session.ts"

type Mine = Pick<Status, "custom" | "dnd" | "dndUntil">

const mineIn = (session: Session) => ({
  ...inStore<Mine>(
    session,
    "status",
    (s) => {
      if (!s.me) return undefined
      const { custom, dnd } = myStatus(s, s.me)
      return { custom, dnd, dndUntil: s.me.status.dndUntil }
    },
    (s, mine) => {
      const now = s.me && myStatus(s, s.me)
      if (!s.me || !now) return s
      return applyLive(
        s,
        {
          _tag: "PresenceChanged",
          memberId: s.me.person.id as never,
          presence: mine.dnd ? "dnd" : now.presence === "dnd" ? "online" : now.presence,
          lastSeen: now.lastSeen,
          ...mine,
        },
        { openConversationId: null },
      )
    },
  ),
  // A rule may show the very same: set by hand, it stays after the rule.
  always: true,
})

/** I turned Do not disturb on or off myself, for the how-manieth time; 0: the server has heard it. Only until then its end
 *  is sent, which says so. */
let byHand = 0
let times = 0
onForgetAccount(() => {
  byHand = 0
})

const saveStatus = (session: Session, change: (now: Mine) => Mine) =>
  saveInTurn(mineIn(session), change, async ({ custom, dnd, dndUntil }) => {
    const said = byHand
    const status = await session.call("me.setStatus", { custom, dnd, ...(said ? { dndUntil } : {}) })
    // Pressed again meanwhile: that one is still to be said.
    if (byHand === said) byHand = 0
    return { custom: status.custom, dnd: status.dnd, dndUntil: status.dndUntil }
  }).catch((e: unknown) => {
    // Nothing newer carries it: it never happened.
    byHand = 0
    throw e
  })

export const setDnd = (session: Session, dnd: boolean, until: Status["dndUntil"] = null) => {
  byHand = ++times
  return saveStatus(session, (now) => ({ ...now, dnd, dndUntil: dnd ? until : null }))
}
export const setCustom = (session: Session, custom: CustomStatus | null, withDnd = false) => {
  const s = session.getState().store
  const turnsOn = withDnd && !(s.me !== null && myStatus(s, s.me).dnd)
  if (turnsOn) byHand = ++times
  return saveStatus(session, (now) =>
    turnsOn ? { custom, dnd: true, dndUntil: (custom?.until ?? null) as Status["dndUntil"] } : { ...now, custom },
  )
}
