// On somebody's profile, for whoever answers reports: what was decided about them, and suspending or banning them without a
// report.
import type { PersonId, PersonRecord } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Failed, Row, RowGroup, Section, Sheet, SkeletonRows, useToast } from "../../ui/index.ts"
import { DecideSheet, type Act, type Choices } from "./DecideSheet.tsx"
import { DecisionCard } from "./DecisionRows.tsx"
import { onDay } from "./parts.tsx"

export const PersonSafety = ({
  open,
  onClose,
  id,
  name,
}: {
  open: boolean
  onClose: () => void
  id: string
  name: string
}) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [record, setRecord] = useState<PersonRecord | "failed" | null>(null)
  const [act, setAct] = useState<Act | null>(null)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    let live = true
    session.call("reports.person", { personId: id as PersonId }).then(
      (r) => live && setRecord(r),
      () => live && setRecord((r) => r ?? "failed"),
    )
    return () => {
      live = false
    }
  }, [session, id, store.reports, tries])
  const decide = ({ reason, days }: Choices) =>
    session.call("reports.sanction", { personId: id as PersonId, action: act as "ban", days, reason }).then((r) => {
      setRecord(r)
      toast(t("report.done"))
    })
  const known = record !== null && record !== "failed" ? record : null
  const standing = known?.standing ?? null
  // One sheet at a time: the question takes this one's place.
  if (act !== null)
    return <DecideSheet key={act} act={act} open={open} onClose={() => setAct(null)} onDecide={decide} />
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={`${t("report.record")}: ${name}`}
      title={<bdi>{name}</bdi>}
      className="md:max-w-110"
    >
      <div data-safety={id} className="flex flex-col gap-2 px-3 pb-4 [--bubble:var(--field)]">
        {record === null ? (
          <SkeletonRows rows={2} />
        ) : known === null ? (
          <Failed
            onRetry={() => {
              setRecord(null)
              setTries((n) => n + 1)
            }}
          />
        ) : (
          <>
            {standing ? (
              <p role="status" className="m-0 px-3 text-body font-semibold">
                {standing.kind === "banned"
                  ? t("report.bannedNow")
                  : t("report.suspendedUntil", { date: onDay(standing.until!) })}
              </p>
            ) : null}
            {known.canAct ? (
              <RowGroup>
                {standing ? (
                  <Row icon="check" label={t("report.do.lift")} onClick={() => setAct("lift")} />
                ) : (
                  <Row icon="clock" tone="danger" label={t("report.do.suspend")} onClick={() => setAct("suspend")} />
                )}
                {standing?.kind === "banned" ? null : (
                  <Row icon="ban" tone="danger" label={t("report.do.ban")} onClick={() => setAct("ban")} />
                )}
              </RowGroup>
            ) : null}
            <Section title={t("report.past")}>
              {known.decisions.length === 0 ? (
                <p className="m-0 px-3 text-sub text-muted">{t("report.pastNone")}</p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {known.decisions.map((d) => (
                    <DecisionCard key={d.id} d={d} />
                  ))}
                </div>
              )}
            </Section>
          </>
        )}
      </div>
    </Sheet>
  )
}
