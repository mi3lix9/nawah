// Saving my status (web `SetStatus` / `ClickedClearStatus` / `ToggledDnd` / `SavedStatus`).
import { type ClearAfter, customStatus } from "@nawah/client"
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
  const save = (a: StatusDraft & { readonly clear: boolean }) =>
    session
      .call("me.setStatus", { custom: customStatus(a, Date.now()), dnd: a.dnd })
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
    save: (d: StatusDraft) => save({ ...d, clear: false }),
    clear: () => save({ emoji: "", text: "", clearAfter: "never", dnd: current()?.dnd ?? false, clear: true }),
    /** Do not disturb on or off, keeping the custom status. */
    toggleDnd: () => {
      const st = current()
      const custom = st?.custom
      return save({
        emoji: custom?.emoji ?? "",
        text: custom?.text ?? "",
        clearAfter: "never",
        dnd: !(st?.dnd ?? false),
        clear: !custom,
      })
    },
  }
}
