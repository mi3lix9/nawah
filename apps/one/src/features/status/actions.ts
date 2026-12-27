// Saving my status. Its text and Do not disturb go to the server together, so a change of one is built on the last of both.
import { applyLive, type ClearAfter, customStatus } from "@nawah/client"
import type { CustomStatus, Status } from "@nawah/contracts"
import { myStatus } from "../../app/select.ts"
import { getUi, setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { onForgetAccount } from "../../session/account.ts"
import { inStore, saveInTurn } from "../../session/saveInTurn.ts"
import type { Session } from "../../session/session.ts"
import { useToast } from "../../ui/index.ts"

export interface StatusDraft {
  readonly emoji: string
  readonly text: string
  /** `same`: the end it has now. */
  readonly clearAfter: ClearAfter | "same"
  /** Do not disturb goes on with it, and ends with it. */
  readonly dnd: boolean
}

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

/** I turned Do not disturb on or off myself, and the server hasn't heard it: only then its end is sent, which says so. */
let byHand = false
onForgetAccount(() => {
  byHand = false
})

const saveStatus = (session: Session, change: (now: Mine) => Mine) =>
  saveInTurn(mineIn(session), change, async ({ custom, dnd, dndUntil }) => {
    const said = byHand
    const status = await session.call("me.setStatus", { custom, dnd, ...(said ? { dndUntil } : {}) })
    if (said) byHand = false
    return { custom: status.custom, dnd: status.dnd, dndUntil: status.dndUntil }
  })

export const setDnd = (session: Session, dnd: boolean, until: Status["dndUntil"] = null) => {
  byHand = true
  return saveStatus(session, (now) => ({ ...now, dnd, dndUntil: dnd ? until : null }))
}
export const setCustom = (session: Session, custom: CustomStatus | null, withDnd = false) => {
  const s = session.getState().store
  const turnsOn = withDnd && !(s.me !== null && myStatus(s, s.me).dnd)
  if (turnsOn) byHand = true
  return saveStatus(session, (now) =>
    turnsOn ? { custom, dnd: true, dndUntil: (custom?.until ?? null) as Status["dndUntil"] } : { ...now, custom },
  )
}

export const useStatusActions = () => {
  const session = useSession()
  const toast = useToast()
  const saved = (f: Promise<boolean>) =>
    f.then(
      () => {
        // A row or a switch shows it by itself; a sheet that closes says it.
        if (getUi().sheet?._tag !== "Status") return
        setUi({ sheet: null })
        toast(t("me.statusUpdated"))
      },
      (e: Error) => toast(e.message),
    )
  return {
    save: ({ dnd, clearAfter, ...words }: StatusDraft) => {
      const s = session.getState().store
      const until = s.me ? myStatus(s, s.me).custom?.until : undefined
      const kept = clearAfter === "same"
      const custom = customStatus({ ...words, clearAfter: kept ? "never" : clearAfter, clear: false }, Date.now())
      return saved(setCustom(session, custom && kept && until !== undefined ? { ...custom, until } : custom, dnd))
    },
    clear: () => saved(setCustom(session, null)),
    /** On, until then or until I turn it off (null), or off. My status stays as it is, with its end. */
    setDnd: (dnd: boolean, until: number | null = null) => saved(setDnd(session, dnd, until as Status["dndUntil"])),
  }
}
