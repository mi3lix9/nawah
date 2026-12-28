// My status and Do not disturb as rows: the same two in Settings and in My account.
import { activeRule, rulesPaused, timeLabel } from "@nawah/client"
import type { Status } from "@nawah/contracts"
import { useState } from "react"
import { customWords, myStatus } from "../../app/select.ts"
import { openSheet } from "../../app/ui.ts"
import { type AllKey, iso, t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Button, IconButton, Row, RowGroup, Sheet } from "../../ui/index.ts"
import { momentWords } from "../statusRules/words.ts"
import { Lead, useOffline } from "../settings/pieces.tsx"
import { useStatusActions } from "./actions.ts"

/** My status, live; null while I'm not loaded. */
export const useMyStatus = () => {
  const { store } = useSessionState()
  return store.me ? { ...myStatus(store, store.me), dndUntil: store.me.status.dndUntil } : null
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
        <span aria-hidden="true" className="flex w-5.5 shrink-0 justify-center text-heading leading-none">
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

const HOUR = 3_600_000
/** Tomorrow at 8 in the morning, here. */
const tomorrow = () => {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  return d.setHours(8, 0, 0, 0)
}
const ENDS: ReadonlyArray<readonly [label: AllKey, until: () => number | null]> = [
  ["dnd.1h", () => Date.now() + HOUR],
  ["dnd.8h", () => Date.now() + 8 * HOUR],
  ["dnd.tomorrow", tomorrow],
  ["dnd.forever", () => null],
]

/** Do not disturb, and until when: one press each. */
const DndSheet = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const actions = useStatusActions()
  const status = useMyStatus()
  const offline = useOffline()
  const pick = (on: boolean, until: number | null) => {
    onClose()
    void actions.setDnd(on, until)
  }
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={t("presence.dnd")}
      title={t("presence.dnd")}
      className="md:max-w-110"
      foot={
        status?.dnd ? (
          <Button wide disabled={offline} onClick={() => pick(false, null)}>
            {t("dnd.off")}
          </Button>
        ) : null
      }
    >
      <div className="flex flex-col gap-2 px-2 pb-3">
        <Lead className="px-2">{t("dnd.lead")}</Lead>
        <RowGroup className="bg-field">
          {ENDS.map(([label, until]) => (
            <Row key={label} icon="moon" label={t(label)} flat disabled={offline} onClick={() => pick(true, until())} />
          ))}
        </RowGroup>
      </div>
    </Sheet>
  )
}

/** The switch, and while it is on when it ends. */
export const DndRow = () => {
  const status = useMyStatus()
  const dnd = status?.dnd ?? false
  const until = status?.dndUntil ?? null
  const actions = useStatusActions()
  const offline = useOffline()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Row
        icon="moon"
        label={t("presence.dnd")}
        sub={t("status.dndSub")}
        on={dnd}
        onToggle={(on) => void actions.setDnd(on)}
        disabled={offline}
      />
      {dnd ? (
        <Row
          icon="clock"
          label={t("dnd.ends")}
          value={until === null ? t("dnd.never") : momentWords(until)}
          disabled={offline}
          onClick={() => setOpen(true)}
        />
      ) : null}
      <DndSheet open={open} onClose={() => setOpen(false)} />
    </>
  )
}
