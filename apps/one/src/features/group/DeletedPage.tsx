// Settings › Deleted Groups: each waits 30 days, and comes back with everyone who was in it.
import { intlTag } from "@nawah/ui/i18n"
import { t } from "../../i18n.ts"
import { Button, Empty, Row, RowGroup } from "../../ui/index.ts"
import { Lead, Page } from "../settings/pieces.tsx"
import { GroupAvatar } from "../shell/avatars.tsx"
import { useDeletedGroups, useDeleteGroup } from "./deleted.ts"
import { DAY } from "./inviteRule.ts"

export const DeletedPage = () => {
  const { list, failed, retry } = useDeletedGroups()
  const { bringBack } = useDeleteGroup()
  const date = new Intl.DateTimeFormat(intlTag(), { day: "numeric", month: "long" })
  const now = Date.now()
  return (
    <Page
      title={t("gs.deletedGroups")}
      root
      state={list !== null ? "ready" : failed ? "failed" : "loading"}
      onRetry={retry}
    >
      {list === null ? null : list.length === 0 ? (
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
    </Page>
  )
}
