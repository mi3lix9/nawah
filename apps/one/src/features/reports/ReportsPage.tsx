// Settings › Server › Reports: what people reported, for the server's owner and whoever they trust. Open ones first, those
// about a child on top.
import { isLate } from "@nawah/client"
import type { Person, ReportCase } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { reportHref } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { iso } from "../../i18n.ts"
import { t } from "./words.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { Button, cn, Empty, Icon, IconButton, Row, RowGroup, Section, Segmented, useToast } from "../../ui/index.ts"
import { type Loaded, useLoad } from "../settings/load.ts"
import { Lead, Page, useOffline } from "../settings/pieces.tsx"
import { PersonAvatar } from "../shell/avatars.tsx"
import { onDay } from "./day.ts"
import { ITEM_ICON } from "./parts.tsx"

const PAGE = 50
/** What this device last saw: the page opens with it, and comes back to it from a report. */
const seen = new WeakMap<Session, Partial<Record<"open" | "closed", ReadonlyArray<ReportCase>>>>()

const Mark = ({ children, strong = false }: { children: string; strong?: boolean }) => (
  <span
    className={cn(
      "inline-flex items-center rounded-pill px-2 py-0.5 text-meta font-semibold",
      strong ? "bg-danger text-on-color" : "bg-warn-soft text-ink",
    )}
  >
    {children}
  </span>
)

const reasonsOf = (c: ReportCase) => c.reasons.map((r) => t(`report.reason.${r}`)).join(" · ")

const CaseRow = ({ c }: { c: ReportCase }) => {
  const late = isLate(c, Date.now())
  const marks = [
    c.child ? { words: t("report.child"), strong: true } : null,
    late ? { words: t("report.late"), strong: false } : null,
    c.appealDueAt ? { words: t("report.appealDue", { date: onDay(c.appealDueAt) }), strong: false } : null,
    c.hidden && c.closedAt === null ? { words: t("report.hidden"), strong: false } : null,
  ].filter((m) => m !== null)
  return (
    <Row
      icon={ITEM_ICON[c.kind]}
      href={reportHref(c.id)}
      label={
        <span className="line-clamp-2">
          <bdi>{c.excerpt || t(`report.kind.${c.kind}`)}</bdi>
        </span>
      }
      sub={
        <span className="flex flex-col items-start gap-1">
          <span>
            {[
              t(`report.kind.${c.kind}`),
              c.subject && c.kind !== "person" ? iso(c.subject.name) : null,
              c.place ? iso(c.place) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <span>
            {c.reports === 0 ? t("report.byProfile") : `${reasonsOf(c)} · ${t("report.people", { count: c.reports })}`}
            {c.outcome && c.closedAt !== null ? ` · ${t(`report.did.${c.outcome}`)}` : ""}
          </span>
          {marks.length > 0 ? (
            <span className="flex flex-wrap gap-1.5 pt-0.5">
              {marks.map((m) => (
                <Mark key={m.words} strong={m.strong}>
                  {m.words}
                </Mark>
              ))}
            </span>
          ) : null}
        </span>
      }
    />
  )
}

const useCases = (which: "open" | "closed") => {
  const session = useSession()
  const { store } = useSessionState()
  const [cases, setCases] = useState(() => seen.get(session)?.[which] ?? null)
  const [state, setState] = useState<Loaded>(cases ? "ready" : "loading")
  const [more, setMore] = useState(false)
  const [tries, setTries] = useState(0)
  const keep = (list: ReadonlyArray<ReportCase>) => {
    seen.set(session, { ...seen.get(session), [which]: list })
    setCases(list)
  }
  const fetchFrom = (offset: number) => session.call("reports.list", { closed: which === "closed", offset })
  useEffect(() => {
    let live = true
    const had = seen.get(session)?.[which] ?? null
    setCases(had)
    setState(had ? "ready" : "loading")
    fetchFrom(0).then(
      (list) => {
        if (!live) return
        keep(list)
        setMore(list.length === PAGE)
        setState("ready")
      },
      () => live && setState((s) => (s === "ready" ? s : "failed")),
    )
    return () => {
      live = false
    }
    // Again whenever the server says that reports moved: my status is a new object then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, which, store.reports, tries])
  const next = () =>
    fetchFrom(cases?.length ?? 0).then(
      (list) => {
        keep([...(cases ?? []), ...list])
        setMore(list.length === PAGE)
      },
      () => {},
    )
  return { cases: cases ?? [], state, more, next, retry: () => setTries((n) => n + 1) }
}

export const ReportsPage = () => {
  const { store } = useSessionState()
  const [which, setWhich] = useState<"open" | "closed">("open")
  const { cases, state, more, next, retry } = useCases(which)
  return (
    <Page title={t("report.screen")}>
      <Segmented
        tabs
        label={t("report.screen")}
        value={which}
        onPick={setWhich}
        options={[
          { value: "open", label: t("report.open"), count: store.reports?.waiting ?? 0 },
          { value: "closed", label: t("report.closed") },
        ]}
      />
      <div role="tabpanel" aria-label={t(`report.${which}`)} data-reports={which} className="flex flex-col gap-2">
        {state === "failed" ? (
          <Empty
            alert
            icon="flag"
            title={t("report.failed")}
            action={<Button onClick={retry}>{t("unsent.retry")}</Button>}
          />
        ) : state === "loading" ? (
          <p role="status" className="m-0 p-4 text-center text-sub text-muted">
            {t("common.loading")}
          </p>
        ) : cases.length === 0 ? (
          <Empty
            icon="flag"
            title={t(which === "open" ? "report.none" : "report.noneClosed")}
            text={t(which === "open" ? "report.noneText" : "report.noneClosedText")}
          />
        ) : (
          <RowGroup>
            {cases.map((c) => (
              <CaseRow key={c.id} c={c} />
            ))}
          </RowGroup>
        )}
        {more ? <Button onClick={() => void next()}>{t("report.more")}</Button> : null}
      </div>
      {store.reports?.owner ? <Trusted /> : null}
    </Page>
  )
}

const trustedSeen = new WeakMap<Session, ReadonlyArray<Person>>()
/** Who else answers reports; the owner alone sees and changes it. */
const Trusted = () => {
  const session = useSession()
  const toast = useToast()
  const offline = useOffline()
  const [people, setPeople] = useState(() => trustedSeen.get(session) ?? [])
  const { store } = useSessionState()
  const keep = (list: ReadonlyArray<Person>) => {
    trustedSeen.set(session, list)
    setPeople(list)
  }
  useLoad("trusted", (s) => s.call("reports.trusted", {}).then(keep))
  // Added in the sheet over this page.
  useEffect(() => {
    let live = true
    session.call("reports.trusted", {}).then(
      (list) => live && keep(list),
      () => {},
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, store.reports])
  const remove = (p: Person) =>
    session.call("reports.setTrusted", { personId: p.id, on: false }).then(keep, (e: Error) => toast(e.message))
  return (
    <Section title={t("report.trusted")}>
      <Lead>{t("report.trustedText")}</Lead>
      <RowGroup>
        {people.map((p) => (
          <Row
            key={p.id}
            lead={<PersonAvatar person={p} size={40} />}
            label={<bdi>{p.displayName}</bdi>}
            sub={iso(`@${p.handle}`)}
            end={
              <IconButton
                icon="close"
                label={t("report.trustedRemove", { name: p.displayName })}
                disabled={offline}
                onClick={() => void remove(p)}
              />
            }
          />
        ))}
        <Row
          icon="userPlus"
          tone="accent"
          label={t("report.trustedAdd")}
          disabled={offline}
          onClick={() => openSheet({ _tag: "PickPeople", target: "trust", key: null })}
        />
      </RowGroup>
      {people.length === 0 ? (
        <p className="m-0 flex items-center gap-2 px-3 text-meta text-muted">
          <Icon name="info" size={16} />
          {t("report.trustedNone")}
        </p>
      ) : null}
    </Section>
  )
}
