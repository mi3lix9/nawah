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
  const set = (custom: CustomStatus | null, dnd: boolean) =>
    session
      .call("me.setStatus", { custom, dnd })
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
    save: (d: StatusDraft) => set(customStatus({ ...d, clear: false }, Date.now()), d.dnd),
    clear: () => set(null, current()?.dnd ?? false),
    /** Do not disturb on or off. The custom status stays as it is, with its end. */
    toggleDnd: () => {
      const st = current()
      return set(st?.custom ?? null, !(st?.dnd ?? false))
    },
  }
}
