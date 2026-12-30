// One report: the item whole, what was said before it, who reported it and why, what was decided about the person before, and
// what to do now. It never folds what somebody I blocked wrote.
import type { DecisionId, ReportCaseId, ReportDetail } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { openSheet } from "../../app/ui.ts"
import { iso } from "../../i18n.ts"
import { t } from "./words.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { type IconName, Row, RowGroup, Section, useToast } from "../../ui/index.ts"
import type { Loaded } from "../settings/load.ts"
import { Note, Page, Steps, useOffline } from "../settings/pieces.tsx"
import { DecideSheet, type Act, type Choices } from "./DecideSheet.tsx"
import { DecisionCard } from "./DecisionRows.tsx"
import { onDay } from "./day.ts"
import { ItemCard } from "./parts.tsx"

const seen = new WeakMap<Session, Map<string, ReportDetail>>()

const useCase = (id: string) => {
  const session = useSession()
  const { store } = useSessionState()
  const [detail, setDetail] = useState(() => seen.get(session)?.get(id) ?? null)
  const [state, setState] = useState<Loaded>(detail ? "ready" : "loading")
  const [tries, setTries] = useState(0)
  const keep = (d: ReportDetail) => {
    seen.set(session, (seen.get(session) ?? new Map()).set(id, d))
    setDetail(d)
    setState("ready")
  }
  useEffect(() => {
    let live = true
    session.call("reports.get", { id: id as ReportCaseId }).then(
      (d) => live && keep(d),
      () => live && setState((s) => (s === "ready" ? s : "failed")),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- again whenever the server says that reports moved
  }, [session, id, store.reports, tries])
  return {
    detail,
    state,
    keep,
    retry: () => {
      setState("loading")
      setTries((n) => n + 1)
    },
  }
}

const ACTS: ReadonlyArray<readonly [Act, IconName]> = [
  ["dismiss", "check"],
  ["delete", "trash"],
  ["close", "lock"],
  ["remove-bot", "bot"],
  ["suspend", "clock"],
  ["ban", "ban"],
]

/** What fits this report. Whether I may is the server's to say; it refuses with words. */
const actsFor = ({ case: c, versions, standing }: ReportDetail, owner: string | null) =>
  ACTS.filter(([act]) => {
    const person = c.subject !== null && c.subject.id !== owner
    switch (act) {
      case "delete":
        return c.kind === "message" || c.kind === "story" || c.kind === "sticker"
      case "close":
        return c.kind === "group" || c.kind === "channel"
      case "remove-bot":
        return c.kind === "bot" || versions[0]?.by?.id.startsWith("b_") === true
      case "suspend":
        return person && standing?.kind !== "banned"
      case "ban":
        return person && standing?.kind !== "banned"
      default:
        return true
    }
  })

export const CasePage = ({ id }: { id: string }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const offline = useOffline()
  const { detail, state, keep, retry } = useCase(id)
  const [act, setAct] = useState<Act | null>(null)
  const [open, setOpen] = useState(false)
  if (detail === null)
    return (
      <Page title={t("report.screen")} state={state} onRetry={retry}>
        {null}
      </Page>
    )
  const { case: c } = detail
  const item = c.kind === "message" || c.kind === "story" || c.kind === "sticker"
  const profile = c.subject && c.subject.id.startsWith("p_") ? c.subject : null
  const decide = (choices: Choices) =>
    session.call("reports.decide", { id: c.id, action: act!, ...choices }).then((d) => {
      keep(d)
      toast(t("report.done"))
    })
  const answer = (decisionId: DecisionId, accept: boolean, reply: string) =>
    session.call("reports.answerAppeal", { decisionId, accept, reply }).then(keep)
  const setKeep = (on: boolean) =>
    session.call("reports.keep", { id: c.id, keep: on }).then(keep, (e: Error) => toast(e.message))
  // The owner's own id, when I'm the owner; a trusted person is told by the server.
  const owner = store.reports?.owner ? (store.me?.person.id ?? null) : null

  return (
    <Page title={t(`report.kind.${c.kind}`)}>
      {c.child ? (
        <div data-guide="" className="flex flex-col gap-2 rounded-card bg-warn-soft py-3 text-ink">
          <h2 className="m-0 px-4 text-name font-bold">
            {t("report.child")} · {t("report.guide")}
          </h2>
          <Steps
            steps={[
              t("report.guide1"),
              t("report.guide2"),
              detail.authority ? t("report.guide3", { authority: iso(detail.authority) }) : t("report.guide3none"),
            ]}
          />
        </div>
      ) : null}
      {detail.earlier.length > 0 ? (
        <Section title={t("report.earlierTitle")}>
          <div className="flex flex-col gap-1.5">
            {detail.earlier.map((m) => (
              <ItemCard key={m.id} item={m} small />
            ))}
          </div>
        </Section>
      ) : null}
      <Section title={t("report.item")} hint={t("report.itemNow")}>
        <div className="flex flex-col gap-2">
          {detail.versions.map((v, i) => (
            <div key={i} className="flex flex-col gap-1">
              {detail.versions.length > 1 ? (
                <h3 className="m-0 px-3 text-meta font-semibold text-ink-2">{t("report.version", { n: i + 1 })}</h3>
              ) : null}
              <ItemCard item={v} files="covered" />
            </div>
          ))}
        </div>
      </Section>
      {c.subject ? (
        <Section title={t("report.answersFor")}>
          <RowGroup>
            <Row
              icon="user"
              label={<bdi>{c.subject.name}</bdi>}
              sub={
                <>
                  {c.subject.handle ? <span className="block">{iso(`@${c.subject.handle}`)}</span> : null}
                  {detail.standing ? (
                    <span className="block font-semibold text-ink">
                      {detail.standing.kind === "banned"
                        ? t("report.bannedNow")
                        : t("report.suspendedUntil", { date: onDay(detail.standing.until!) })}
                    </span>
                  ) : null}
                </>
              }
              {...(profile ? { onClick: () => openSheet({ _tag: "Profile", id: profile.id }) } : {})}
            />
          </RowGroup>
        </Section>
      ) : null}
      {detail.entries.length > 0 ? (
        <Section title={t("report.who")}>
          <div className="flex flex-col gap-1.5">
            {detail.entries.map((e, i) => (
              <div key={i} data-entry="" className="flex flex-col gap-1 rounded-card bg-bubble p-4">
                <p className="m-0 flex flex-wrap items-baseline gap-x-2">
                  <b className="text-body font-semibold">{t(`report.reason.${e.reason}`)}</b>
                  <span className="text-meta text-muted">
                    {e.reporter
                      ? iso(e.reporter.name)
                      : t(c.subject?.id === store.me?.person.id ? "report.whoHidden" : "report.whoGone")}
                    {" · "}
                    {onDay(e.at)}
                  </span>
                </p>
                {e.note ? (
                  <p dir="auto" className="m-0 text-sub wrap-anywhere whitespace-pre-wrap text-ink-2 select-text">
                    {e.note}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        </Section>
      ) : null}
      {detail.decisions.length > 0 ? (
        <Section title={t("report.decisions")}>
          <div className="flex flex-col gap-1.5">
            {detail.decisions.map((d) => (
              <DecisionCard key={d.id} d={d} {...(c.canDecide ? { onAnswer: answer } : {})} />
            ))}
          </div>
        </Section>
      ) : null}
      {profile ? (
        <Section title={t("report.past")}>
          {detail.past.length === 0 ? (
            <p className="m-0 px-3 text-sub text-muted">{t("report.pastNone")}</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {detail.past.map((d) => (
                <DecisionCard key={d.id} d={d} />
              ))}
            </div>
          )}
        </Section>
      ) : null}
      {c.closedAt !== null ? (
        <RowGroup>
          <Row
            icon="shield"
            label={t("report.keep")}
            sub={t("report.keepText")}
            on={c.keep}
            disabled={offline}
            onToggle={(on) => void setKeep(on)}
          />
        </RowGroup>
      ) : !c.canDecide ? (
        <Note icon="lock" title={t("report.decide")}>
          {t("report.notYours")}
        </Note>
      ) : (
        <Section title={t("report.decide")} {...(c.child ? { hint: t("report.neutral") } : {})}>
          <RowGroup>
            {actsFor(detail, owner).map(([a, icon]) => (
              <Row
                key={a}
                icon={icon}
                label={t(`report.do.${a}`)}
                tone={a === "dismiss" ? "plain" : "danger"}
                disabled={offline}
                onClick={() => {
                  setAct(a)
                  setOpen(true)
                }}
              />
            ))}
          </RowGroup>
        </Section>
      )}
      {act ? (
        <DecideSheet
          key={act}
          act={act}
          open={open}
          onClose={() => setOpen(false)}
          item={item}
          neutral={c.child}
          onDecide={decide}
        />
      ) : null}
    </Page>
  )
}
