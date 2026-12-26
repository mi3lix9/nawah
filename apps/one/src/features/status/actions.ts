// Saving my status.
import { type ClearAfter, customStatus } from "@nawah/client"
import type { CustomStatus } from "@nawah/contracts"
import { myStatus } from "../../app/select.ts"
import { setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { useToast } from "../../ui/index.ts"

export interface StatusDraft {
  readonly emoji: string
  readonly text: string
  readonly clearAfter: ClearAfter
  readonly dnd: boolean
}

export const useStatusActions = () => {
  const session = useSession()
  const toast = useToast()
  /** `dndUntil` left out: an end that is set stays. */
  const set = (custom: CustomStatus | null, dnd: boolean, dndUntil?: number | null) =>
    session
      .call("me.setStatus", { custom, dnd, ...(dndUntil === undefined ? {} : { dndUntil: dndUntil as never }) })
      .then((status) => {
        session.update((s) => (s.me ? { ...s, me: { ...s.me, status } } : s))
        setUi((u) => (u.sheet?._tag === "Status" ? { sheet: null } : {}))
        toast(t("me.statusUpdated"))
      })
      .catch((e: Error) => toast(e.message))
  const current = () => {
    const s = session.getState().store
    return s.me ? myStatus(s, s.me) : null
  }
  return {
    /** Do not disturb that a suggestion turned on ends with it. */
    save: (d: StatusDraft) => {
      const custom = customStatus({ ...d, clear: false }, Date.now())
      const turnsOn = d.dnd && !(current()?.dnd ?? false)
      return set(custom, d.dnd, turnsOn ? (custom?.until ?? null) : undefined)
    },
    clear: () => set(null, current()?.dnd ?? false),
    /** Do not disturb on, until then or until I turn it off (null), or off. My status stays as it is, with its end. */
    setDnd: (dnd: boolean, until: number | null = null) => set(current()?.custom ?? null, dnd, until),
  }
}
