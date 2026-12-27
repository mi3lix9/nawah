// Settings › Deleted Groups: each waits 30 days, and comes back with everyone who was in it.
import { intlTag } from "@nawah/ui/i18n"
import { back } from "../../app/nav.ts"
import { useShell } from "../../app/shellContext.ts"
import { t } from "../../i18n.ts"
import { Button, Empty, Failed, KeepLive, PageHeader, Row, RowGroup } from "../../ui/index.ts"
import { GroupAvatar } from "../shell/avatars.tsx"
import { useDeletedGroups, useDeleteGroup } from "./deleted.ts"
import { DAY } from "./inviteRule.ts"
import { Lead, Loading } from "./settings/Page.tsx"

export const DeletedPage = () => {
  const { single } = useShell()
  const { list, failed, retry } = useDeletedGroups()
  const { bringBack } = useDeleteGroup()
  const date = new Intl.DateTimeFormat(intlTag(), { day: "numeric", month: "long" })
  const now = Date.now()
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title={t("gs.deletedGroups")} {...(single ? { onBack: back } : {})} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <KeepLive />
        <div className="mx-auto flex min-h-full w-full max-w-column flex-col gap-2 px-3 pb-8">
          {list === null ? (
            failed ? (
              <Failed title={t("gs.deletedFailed")} onRetry={retry} />
            ) : (
              <Loading />
            )
          ) : list.length === 0 ? (
            <Empty icon="trash" title={t("gs.nothingDeleted")} text={t("gs.deletedLead")} />
          ) : (
            <>
              <Lead>{t("gs.deletedLead")}</Lead>
              <RowGroup>
                {list.map(({ group, deletedAt, goneAt }) => (
                  <Row
                    key={group.id}
                    lead={<GroupAvatar group={group} size={40} />}
                    label={<bdi>{group.name}</bdi>}
                    sub={`${t("gs.deletedOn", { date: date.format(deletedAt) })} · ${t("gs.daysLeft", {
                      count: Math.max(1, Math.ceil((goneAt - now) / DAY)),
                    })}`}
                    end={<Button onClick={() => void bringBack(group.id)}>{t("gs.bringBack")}</Button>}
                  />
                ))}
              </RowGroup>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
