// Report: why, a note if they like, and exactly what is sent, which the server makes. Then "Report sent", and blocking them.
import { isBlockedByMe } from "@nawah/client"
import {
  MAX_REPORT_NOTE,
  REPORT_REASONS,
  type ReportPreview,
  type ReportReason,
  type ReportTarget,
} from "@nawah/contracts"
import { useEffect, useState } from "react"
import { openSheet, type Sheet as AnySheet } from "../../app/ui.ts"
import { iso } from "../../i18n.ts"
import { t } from "./words.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Check, Choice, Failed, Field, Icon, Sheet, SkeletonRows } from "../../ui/index.ts"
import { block } from "../privacy/actions.ts"
import { useOffline } from "../settings/pieces.tsx"
import { ItemCard, Wrong } from "./parts.tsx"

export type ReportAsk = Extract<AnySheet, { _tag: "Report" }>

const usePreview = (target: ReportTarget) => {
  const session = useSession()
  const [got, setGot] = useState<ReportPreview | { readonly why: string } | null>(null)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    let live = true
    setGot(null)
    session.call("reports.preview", { target }).then(
      (p) => live && setGot(p),
      (e: Error) => live && setGot({ why: e.message }),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- by what it names
  }, [session, target.kind, target.id, tries])
  return { got, retry: () => setTries((n) => n + 1) }
}

const Sent = ({ ask }: { ask: ReportAsk }) => {
  const session = useSession()
  const { store } = useSessionState()
  const [wrong, setWrong] = useState<string | null>(null)
  const { person } = ask
  const blocked = person !== null && isBlockedByMe(store, person.id)
  const hidden = ["message", "story", "sticker"].includes(ask.target.kind)
  const go = () => {
    if (!person) return
    setWrong(null)
    block(session, [person.id]).catch((e: Error) => setWrong(e.message))
  }
  return (
    <div data-report-sent="" className="flex flex-col items-center gap-2 px-6 pt-2 pb-4 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-pill bg-accent-soft text-accent-text">
        <Icon name="check" size={32} />
      </span>
      <p role="status" className="m-0 text-body text-ink-2">
        {t("report.sentText")} {hidden ? t("report.sentHidden") : ""}
      </p>
      {person === null ? null : blocked ? (
        <p role="status" className="m-0 pt-2 text-sub font-semibold">
          {t("report.blocked")}
        </p>
      ) : (
        <Button variant="danger" className="mt-2" onClick={go}>
          <Icon name="ban" size={20} />
          {t("report.block", { name: iso(person.name) })}
        </Button>
      )}
      <Wrong>{wrong}</Wrong>
    </div>
  )
}

export const ReportSheet = ({ ask, open }: { ask: ReportAsk; open: boolean }) => {
  const session = useSession()
  const offline = useOffline()
  const { got, retry } = usePreview(ask.target)
  const [reason, setReason] = useState<ReportReason | null>(null)
  const [note, setNote] = useState("")
  const [earlier, setEarlier] = useState(true)
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const close = () => openSheet(null)
  const title = t(`report.title.${ask.target.kind}`, { name: iso(ask.name) })
  const ready = got !== null && "item" in got ? got : null

  const send = () => {
    if (reason === null) return
    setBusy(true)
    setWrong(null)
    session
      .call("reports.send", { target: ask.target, reason, note: note.trim(), earlier })
      .then(
        () => setSent(true),
        (e: Error) => setWrong(e.message),
      )
      .finally(() => setBusy(false))
  }

  return (
    <Sheet
      open={open}
      onCancel={close}
      label={title}
      title={sent ? t("report.sent") : title}
      className="md:max-w-110"
      foot={
        sent ? (
          <Button wide onClick={close}>
            {t("common.close")}
          </Button>
        ) : (
          <>
            <Wrong>{wrong}</Wrong>
            <Button
              variant="main"
              wide
              busy={busy}
              disabled={offline || reason === null || ready === null}
              onClick={send}
            >
              {t("report.send")}
            </Button>
          </>
        )
      }
    >
      {sent ? (
        <Sent ask={ask} />
      ) : (
        <div data-report={ask.target.kind} className="flex flex-col gap-4 px-3 pb-3">
          <section className="flex flex-col gap-2">
            <h3 className="m-0 px-1 text-sub font-semibold">{t("report.why")}</h3>
            <Choice
              label={t("report.why")}
              className="bg-field"
              value={reason}
              onPick={setReason}
              options={REPORT_REASONS.map((r) => ({ value: r, label: t(`report.reason.${r}`) }))}
            />
            {reason === "child" ? (
              <p role="status" className="m-0 rounded-control bg-warn-soft px-3 py-2 text-sub font-medium">
                {t("report.childNow")}
              </p>
            ) : null}
          </section>
          <Field label={t("report.note")} rows={3} maxLength={MAX_REPORT_NOTE} value={note} onChange={setNote} />
          <section className="flex flex-col gap-2 [--bubble:var(--field)]">
            <h3 className="m-0 px-1 text-sub font-semibold">{t("report.sends")}</h3>
            {got === null ? (
              <SkeletonRows rows={1} />
            ) : ready === null ? (
              <Failed title={t("report.failed")} text={"why" in got ? got.why : ""} onRetry={retry} />
            ) : (
              <>
                {ready.earlier.length > 0 ? (
                  <>
                    <Check
                      label={t("report.earlier", { count: ready.earlier.length })}
                      checked={earlier}
                      onToggle={setEarlier}
                    />
                    {earlier ? (
                      <div data-earlier="" className="flex flex-col gap-1.5">
                        {ready.earlier.map((m) => (
                          <ItemCard key={m.id} item={m} small />
                        ))}
                      </div>
                    ) : null}
                  </>
                ) : null}
                <ItemCard item={ready.item} />
              </>
            )}
            <p className="m-0 px-1 text-meta text-muted">
              {t("report.sendsTo")} {t("report.quiet")}
            </p>
          </section>
        </div>
      )}
    </Sheet>
  )
}
