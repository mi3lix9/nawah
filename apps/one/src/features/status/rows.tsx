// My status and Do not disturb as rows: the same two in Settings and in My account.
import { activeRule, rulesPaused, timeLabel } from "@nawah/client"
import type { Status } from "@nawah/contracts"
import { customWords, myStatus } from "../../app/select.ts"
import { openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { IconButton, Row } from "../../ui/index.ts"
import { momentWords } from "../statusRules/words.ts"
import { useOffline } from "../settings/pieces.tsx"
import { useStatusActions } from "./actions.ts"

/** My status, live; null while I'm not loaded. */
export const useMyStatus = () => {
  const { store } = useSessionState()
  return store.me ? myStatus(store, store.me) : null
}

/** When it goes by itself: "Until 14:30". */
export const endWords = (custom: NonNullable<Status["custom"]>) =>
  custom.until
    ? t("status.until", {
        time: new Date(custom.until).getHours() === 23 ? timeLabel(custom.until) : momentWords(custom.until),
      })
    : t("status.untilCleared")

/** My status, or a way to set one; ✕ clears it. */
export const StatusRow = () => {
  const { statusRules } = useSessionState().store
  const custom = useMyStatus()?.custom
  const rule = rulesPaused(statusRules, Date.now()) ? null : activeRule(statusRules)
  const actions = useStatusActions()
  const off = useOffline()
  return custom ? (
    <Row
      lead={
        <span aria-hidden="true" className="flex w-5.5 shrink-0 justify-center text-title leading-none">
          {custom.emoji ?? "💬"}
        </span>
      }
      label={<bdi>{custom.text ?? customWords(custom)}</bdi>}
      sub={
        rule && rule.rule.set.text === custom.text
          ? t("rules.fromSet", { name: iso(rule.group.name) })
          : endWords(custom)
      }
      onClick={() => openSheet({ _tag: "Status" })}
      disabled={off}
      end={off ? null : <IconButton label={t("clearStatus")} icon="close" onClick={() => void actions.clear()} />}
    />
  ) : (
    <Row icon="smile" label={t("setStatus")} onClick={() => openSheet({ _tag: "Status" })} disabled={off} />
  )
}

export const DndRow = () => {
  const dnd = useMyStatus()?.dnd ?? false
  const actions = useStatusActions()
  return (
    <Row
      icon="moon"
      label={t("presence.dnd")}
      sub={t("status.dndSub")}
      on={dnd}
      onToggle={() => void actions.toggleDnd()}
      disabled={useOffline()}
    />
  )
}
