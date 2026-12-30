// Settings › Privacy and safety › Decisions about you: what was removed or decided, why and until when, and the one appeal.
import { myDecisionTitle } from "@nawah/client"
import { MAX_APPEAL, type MyDecision } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { t } from "./words.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { Button, Empty, Field } from "../../ui/index.ts"
import { useLoad } from "../settings/load.ts"
import { Page, useOffline } from "../settings/pieces.tsx"
import { useNow } from "../stories/data.ts"
import { onDay } from "./day.ts"
import { Wrong } from "./parts.tsx"

/** One decision, also on the page of somebody who can't sign in any more. `onAppeal` rejects with why it can't be sent. */
export const MyDecisionCard = ({
  d,
  offline = false,
  onAppeal,
}: {
  d: MyDecision
  offline?: boolean
  onAppeal: (text: string) => Promise<unknown>
}) => {
  const now = useNow(60_000)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState<string | null>(null)
  const send = () => {
    setBusy(true)
    setWrong(null)
    onAppeal(text.trim())
      .then(
        () => setOpen(false),
        (e: Error) => setWrong(e.message),
      )
      .finally(() => setBusy(false))
  }
  const runs = !d.undone && d.until !== null && d.until > now
  return (
    <section
      data-my-decision={d.action}
      aria-label={myDecisionTitle(d, now)}
      className="flex flex-col gap-2 rounded-card bg-bubble p-4 text-start"
    >
      <h2 className="m-0 text-name leading-snug font-bold wrap-anywhere">{myDecisionTitle(d, now)}</h2>
      <p className="m-0 text-meta text-muted">
        {onDay(d.at)}
        {d.until !== null ? ` · ${t("report.until", { date: onDay(d.until) })}` : ""}
        {d.undone ? ` · ${t("report.undone")}` : ""}
      </p>
      {d.excerpt && d.action !== "suspend" && d.action !== "ban" ? (
        <p dir="auto" className="m-0 rounded-control bg-field px-3 py-2 text-sub wrap-anywhere text-ink-2">
          {d.excerpt}
        </p>
      ) : null}
      <p dir="auto" className="m-0 text-body wrap-anywhere whitespace-pre-wrap">
        {d.reason ?? t("report.why.none")}
      </p>
      {runs && d.action === "suspend" ? <p className="m-0 text-sub text-ink-2">{t("report.mineCan")}</p> : null}
      {d.appeal ? (
        <div data-appeal="" className="flex flex-col gap-1 rounded-control bg-field p-3">
          <h3 className="m-0 text-meta font-semibold text-ink-2">{t("report.appeal")}</h3>
          <p dir="auto" className="m-0 text-sub wrap-anywhere whitespace-pre-wrap">
            {d.appeal.text}
          </p>
          <p role="status" dir="auto" className="m-0 text-sub wrap-anywhere text-ink-2">
            {d.appeal.answeredAt === null ? (
              t("report.appealWaits", { date: onDay(d.appeal.dueAt) })
            ) : (
              <>
                <b>{t(d.appeal.accepted ? "report.appealYes" : "report.appealNo")}</b> {d.appeal.reply}
              </>
            )}
          </p>
        </div>
      ) : d.appealUntil === null ? null : open ? (
        <form
          className="flex flex-col gap-3 pt-1"
          onSubmit={(e) => {
            e.preventDefault()
            if (text.trim() !== "" && !busy) send()
          }}
        >
          <Field
            label={t("report.appealLabel")}
            rows={4}
            maxLength={MAX_APPEAL}
            value={text}
            onChange={setText}
            autoFocus
          />
          <Wrong>{wrong}</Wrong>
          <div className="flex flex-wrap gap-2">
            <Button variant="main" busy={busy} disabled={offline || text.trim() === ""} onClick={send}>
              {t("report.appealSend")}
            </Button>
            <Button onClick={() => setOpen(false)}>{t("common.cancel")}</Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col items-start gap-2 pt-1">
          <p className="m-0 text-meta text-muted">
            {t("report.appealText", { date: onDay(d.appealUntil) })}
            {d.action === "remove-bot" ? ` ${t("report.appealBot")}` : ""}
          </p>
          <Button onClick={() => setOpen(true)}>{t("report.appeal")}</Button>
        </div>
      )}
    </section>
  )
}

const seen = new WeakMap<Session, ReadonlyArray<MyDecision>>()

export const MinePage = () => {
  const session = useSession()
  const { store } = useSessionState()
  const offline = useOffline()
  const [list, setList] = useState(() => seen.get(session) ?? [])
  const keep = (next: ReadonlyArray<MyDecision>) => {
    seen.set(session, next)
    setList(next)
  }
  const load = (s: Session) => s.call("reports.mine", {}).then(keep)
  const { state, retry } = useLoad("decisions", load)
  // An answer came, or something new was decided.
  useEffect(() => void load(session).catch(() => {}), [session, store.reports])
  const appeal = (d: MyDecision) => (text: string) =>
    session
      .call("reports.appeal", { decisionId: d.id, text })
      .then((next) => keep((seen.get(session) ?? []).map((x) => (x.id === next.id ? next : x))))
  return (
    <Page title={t("report.mine")} root state={state} onRetry={retry}>
      {list.length === 0 ? (
        <Empty icon="shield" title={t("report.mineNone")} text={t("report.mineNoneText")} />
      ) : (
        list.map((d) => <MyDecisionCard key={d.id} d={d} offline={offline} onAppeal={appeal(d)} />)
      )}
    </Page>
  )
}
