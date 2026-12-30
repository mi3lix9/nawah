// Group settings › Reports: messages of this Group that somebody reported, for whoever may delete messages. Who reported them
// isn't said.
import type { GroupView } from "@nawah/client"
import type { GroupReport } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { Button, Confirm, Empty, useToast } from "../../../ui/index.ts"
import { DecideSheet } from "../../reports/DecideSheet.tsx"
import { ItemCard } from "../../reports/parts.tsx"
import { Lead, Page, Waiting } from "./Page.tsx"

export const ReportsPage = ({ view }: { view: GroupView }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const groupId = view.group.id
  const [list, setList] = useState<ReadonlyArray<GroupReport> | null>(null)
  const [failed, setFailed] = useState(false)
  const [picked, setPicked] = useState<GroupReport | null>(null)
  const [asking, setAsking] = useState<"delete" | "dismiss" | null>(null)
  const load = () => {
    setFailed(false)
    session.call("reports.inGroup", { groupId }).then(setList, () => setFailed(true))
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- again whenever the server says that reports moved
  useEffect(load, [session, groupId, store.reports])
  const decide = (r: GroupReport, action: "delete" | "dismiss", reason: string) =>
    session.call("reports.decideInGroup", { id: r.id, action, reason }).then(() => {
      setList((l) => l?.filter((x) => x.id !== r.id) ?? null)
      toast(t("report.groupDone"))
    })
  const ask = (r: GroupReport, what: "delete" | "dismiss") => () => {
    setPicked(r)
    setAsking(what)
  }
  return (
    <Page title={t("report.screen")}>
      {list === null ? (
        <Waiting failed={failed} title={t("report.failed")} retry={load} />
      ) : list.length === 0 ? (
        <Empty icon="flag" title={t("report.groupNone")} text={t("report.groupNoneText")} />
      ) : (
        <>
          <Lead>{t("report.groupLead")}</Lead>
          {list.map((r) => (
            <div key={r.id} data-group-report="" className="flex flex-col gap-2">
              <ItemCard item={r.item} files="covered" />
              <div className="flex flex-wrap items-center gap-2 px-1 pb-2">
                <span className="min-w-0 basis-full text-sub font-semibold text-ink-2">
                  {r.reasons.map((x) => t(`report.reason.${x}`)).join(" · ")}
                </span>
                <Button onClick={ask(r, "dismiss")}>{t("report.do.dismiss")}</Button>
                <Button variant="danger" onClick={ask(r, "delete")}>
                  {t("report.do.delete")}
                </Button>
              </div>
            </div>
          ))}
        </>
      )}
      {picked ? (
        <>
          <DecideSheet
            key={picked.id}
            act="delete"
            open={asking === "delete"}
            onClose={() => setAsking(null)}
            onDecide={({ reason }) => decide(picked, "delete", reason)}
          />
          <Confirm
            open={asking === "dismiss"}
            onClose={() => setAsking(null)}
            danger={false}
            title={t("report.do.dismiss")}
            text={t("report.groupDismiss")}
            action={t("report.do.dismiss")}
            onConfirm={() => void decide(picked, "dismiss", "").catch((e: Error) => toast(e.message))}
          />
        </>
      ) : null}
    </Page>
  )
}
