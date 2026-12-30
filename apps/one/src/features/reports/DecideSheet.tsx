// Deciding about a report, or about a person from their profile: what happens, for how long, and why, in one sheet that asks
// before anything is done.
import { MAX_DECISION_REASON, SUSPEND_DAYS, type SuspendDays } from "@nawah/contracts"
import { useState } from "react"
import { t } from "../../i18n.ts"
import { Button, Check, Field, Sheet } from "../../ui/index.ts"
import { ChipChoice, useOffline } from "../settings/pieces.tsx"
import { Wrong } from "./parts.tsx"

export type Act = "dismiss" | "delete" | "suspend" | "ban" | "close" | "remove-bot" | "lift"
export interface Choices {
  readonly reason: string
  readonly days: SuspendDays | null
  readonly deleteItem: boolean
  readonly madeUp: boolean
}

export const DecideSheet = ({
  act,
  open,
  onClose,
  item = false,
  neutral = false,
  onDecide,
}: {
  act: Act
  open: boolean
  onClose: () => void
  /** There is an item that can go with the person. */
  item?: boolean
  /** The person gets a neutral text: what is written stays with us. */
  neutral?: boolean
  /** Rejects with why it can't be done. */
  onDecide: (choices: Choices) => Promise<unknown>
}) => {
  const offline = useOffline()
  const [reason, setReason] = useState("")
  const [days, setDays] = useState<SuspendDays>(7)
  const [deleteItem, setDeleteItem] = useState(true)
  const [madeUp, setMadeUp] = useState(false)
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState<string | null>(null)
  const sanction = act === "suspend" || act === "ban"
  const go = () => {
    setBusy(true)
    setWrong(null)
    onDecide({
      reason: reason.trim(),
      days: act === "suspend" ? days : null,
      deleteItem: item && sanction && deleteItem,
      madeUp: act === "dismiss" && madeUp,
    })
      .then(onClose, (e: Error) => setWrong(e.message))
      .finally(() => setBusy(false))
  }
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={t(`report.do.${act}`)}
      title={t(`report.do.${act}`)}
      className="md:max-w-110"
      foot={
        <>
          <Wrong>{wrong}</Wrong>
          <Button
            variant={act === "dismiss" || act === "lift" ? "main" : "danger"}
            wide
            busy={busy}
            disabled={offline || (act !== "dismiss" && reason.trim() === "")}
            onClick={go}
          >
            {t(`report.do.${act}`)}
          </Button>
        </>
      }
    >
      <div data-decide={act} className="flex flex-col gap-4 px-4 pb-3">
        <p className="m-0 text-body">{t(`report.sure.${act}`)}</p>
        {act === "suspend" ? (
          <div className="flex flex-col gap-1">
            <h3 className="m-0 text-sub font-semibold">{t("report.howLong")}</h3>
            <div className="-mx-3">
              <ChipChoice
                label={t("report.howLong")}
                value={String(days)}
                options={SUSPEND_DAYS.map((d) => [String(d), t("report.days", { count: d })] as const)}
                onPick={(d) => setDays(Number(d) as SuspendDays)}
              />
            </div>
          </div>
        ) : null}
        {item && sanction ? (
          <Check label={t("report.alsoDelete")} checked={deleteItem} onToggle={setDeleteItem} />
        ) : null}
        {act === "dismiss" ? (
          <div className="flex flex-col">
            <Check label={t("report.madeUp")} checked={madeUp} onToggle={setMadeUp} />
            <p className="m-0 text-meta text-muted">{t("report.madeUpText")}</p>
          </div>
        ) : (
          <Field
            label={t("report.reasonLabel")}
            hint={neutral ? `${t("report.neutral")} ${t("report.reasonInside")}` : t("report.reasonHint")}
            rows={3}
            maxLength={MAX_DECISION_REASON}
            value={reason}
            onChange={setReason}
          />
        )}
      </div>
    </Sheet>
  )
}
