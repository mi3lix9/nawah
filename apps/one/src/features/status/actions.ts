// My status as the sheets and rows change it: what is saved, and what is said about it.
import { type ClearAfter, customStatus } from "@nawah/client"
import type { Status } from "@nawah/contracts"
import { myStatus } from "../../app/select.ts"
import { getUi, setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { useToast } from "../../ui/index.ts"
import { setCustom, setDnd } from "./save.ts"

export interface StatusDraft {
  readonly emoji: string
  readonly text: string
  /** `same`: the end it has now. */
  readonly clearAfter: ClearAfter | "same"
  /** Do not disturb goes on with it, and ends with it. */
  readonly dnd: boolean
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
