// Decisions as whoever answers reports reads them: what, when, by whom, why, and the appeal with its answer.
import type { Decision, DecisionId } from "@nawah/contracts"
import { MAX_DECISION_REASON } from "@nawah/contracts"
import { useState } from "react"
import { iso } from "../../i18n.ts"
import { t } from "./words.ts"
import { Button, Field } from "../../ui/index.ts"
import { useOffline } from "../settings/pieces.tsx"
import { onDay } from "./day.ts"
import { Wrong } from "./parts.tsx"

export const DecisionCard = ({
  d,
  onAnswer,
}: {
  d: Decision
  /** Left out: this one can't be answered here. */
  onAnswer?: (id: DecisionId, accept: boolean, reply: string) => Promise<unknown>
}) => {
  const name = d.by ? iso(d.by.name) : t("report.gone")
  return (
    <div data-decision={d.action} className="flex flex-col gap-1.5 rounded-card bg-bubble p-4">
      <p className="m-0 flex flex-wrap items-baseline gap-x-2">
        <b className="text-body font-semibold">
          {t(`report.did.${d.action}`)}
          {d.days ? ` · ${t("report.days", { count: d.days })}` : ""}
        </b>
        <span className="text-meta text-muted">
          {onDay(d.at)} · {t(d.moderator ? "report.byMod" : "report.by", { name })}
        </span>
      </p>
      {d.reason ? (
        <p dir="auto" className="m-0 text-sub wrap-anywhere whitespace-pre-wrap text-ink-2">
          {d.reason}
        </p>
      ) : null}
      {d.undone ? <p className="m-0 text-meta font-semibold text-ink-2">{t("report.undone")}</p> : null}
      {d.appeal ? (
        <div data-appeal="" className="mt-1 flex flex-col gap-1.5 rounded-control bg-field p-3">
          <h3 className="m-0 text-meta font-semibold text-ink-2">{t("report.appealTheirs")}</h3>
          <p dir="auto" className="m-0 text-body wrap-anywhere whitespace-pre-wrap select-text">
            {d.appeal.text}
          </p>
          {d.appeal.answeredAt !== null ? (
            <p dir="auto" className="m-0 text-sub wrap-anywhere text-ink-2">
              <b>{t(d.appeal.accepted ? "report.appealYes" : "report.appealNo")}</b> {d.appeal.reply}
            </p>
          ) : onAnswer ? (
            <Answer d={d} dueAt={d.appeal.dueAt} onAnswer={onAnswer} />
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

const Answer = ({
  d,
  dueAt,
  onAnswer,
}: {
  d: Decision
  dueAt: number
  onAnswer: (id: DecisionId, accept: boolean, reply: string) => Promise<unknown>
}) => {
  const offline = useOffline()
  const [reply, setReply] = useState("")
  const [busy, setBusy] = useState<"yes" | "no" | null>(null)
  const [wrong, setWrong] = useState<string | null>(null)
  const go = (accept: boolean) => {
    setBusy(accept ? "yes" : "no")
    setWrong(null)
    onAnswer(d.id, accept, reply.trim())
      .catch((e: Error) => setWrong(e.message))
      .finally(() => setBusy(null))
  }
  const off = offline || reply.trim() === "" || busy !== null
  return (
    <>
      <p className="m-0 text-meta text-ink-2">{t("report.appealDue", { date: onDay(dueAt) })}</p>
      <Field
        label={t("report.answer")}
        hint={t("report.reasonHint")}
        rows={2}
        maxLength={MAX_DECISION_REASON}
        value={reply}
        onChange={setReply}
      />
      <p className="m-0 text-meta text-muted">
        {t(d.action === "remove-bot" ? "report.sure.remove-bot" : "report.acceptText")}
      </p>
      <Wrong>{wrong}</Wrong>
      <div className="flex flex-wrap gap-2">
        <Button variant="main" busy={busy === "yes"} disabled={off} onClick={() => go(true)}>
          {t("report.accept")}
        </Button>
        <Button busy={busy === "no"} disabled={off} onClick={() => go(false)}>
          {t("report.refuse")}
        </Button>
      </div>
    </>
  )
}
