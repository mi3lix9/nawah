// Group settings › Banned people: who, by whom and why, newest first, each with a way back.
import { type GroupView, knownName, removeBan, setBans } from "@nawah/client"
import type { GroupBan } from "@nawah/contracts"
import { intlTag } from "@nawah/ui/i18n"
import { useEffect, useState } from "react"
import { openGroupSettings } from "../../../app/nav.ts"
import { iso, t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { Button, Empty, Icon, Row, RowGroup, useToast } from "../../../ui/index.ts"
import { bannedNames } from "../MemberActions.tsx"
import { Lead, Page, Waiting } from "./Page.tsx"
import { useMembersById } from "./PeoplePick.tsx"

const PART = 50

export const BannedPage = ({ view }: { view: GroupView }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const groupId = view.group.id
  const bans = store.bans[groupId]
  const { rows: admins } = useMembersById(view, bans?.map((b) => b.by as string) ?? [])
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const load = (before: number | null) => {
    setBusy(true)
    setFailed(false)
    return session
      .call("groups.bans", { groupId, before, limit: PART })
      .then(
        (page) => {
          session.update((s) => setBans(s, groupId, page, before !== null))
          setMore(page.length === PART)
        },
        (e: Error) => {
          setFailed(true)
          if (before !== null) toast(e.message)
        },
      )
      .finally(() => setBusy(false))
  }
  useEffect(() => void load(null), [session, groupId])
  const nameOf = (id: string) =>
    bannedNames.get(id) ?? knownName(store, id) ?? admins.find((m) => m.id === id)?.name ?? t("gs.someone")
  const date = new Intl.DateTimeFormat(intlTag(), { day: "numeric", month: "long", year: "numeric" })
  const allow = (b: GroupBan) => {
    const name = nameOf(b.memberId)
    session.call("groups.unban", { groupId, memberId: b.memberId }).then(
      () => {
        session.update((s) => removeBan(s, groupId, b.memberId))
        toast(t("gs.canJoinAgain", { name: iso(name) }))
      },
      (e: Error) => toast(e.message),
    )
  }
  return (
    <Page title={t("gs.banned")}>
      {bans === undefined ? (
        <Waiting failed={failed} title={t("gs.bannedFailed")} retry={() => void load(null)} />
      ) : bans.length === 0 ? (
        <Empty
          icon="ban"
          title={t("gs.nobodyBanned")}
          text={t("gs.nobodyBannedText")}
          action={<Button onClick={() => openGroupSettings(groupId, "members")}>{t("gs.openMembers")}</Button>}
        />
      ) : (
        <>
          <Lead>{t("gs.bannedLead")}</Lead>
          <RowGroup>
            {bans.map((b) => (
              <Row
                key={b.memberId}
                lead={<Icon name="ban" size={22} className="text-ink-2" />}
                label={<bdi>{nameOf(b.memberId)}</bdi>}
                sub={
                  <>
                    <span className="block">
                      {t("gs.bannedBy", { name: iso(nameOf(b.by)), date: date.format(b.createdAt) })}
                    </span>
                    {b.reason ? <span className="block">{t("gs.reason", { reason: iso(b.reason) })}</span> : null}
                  </>
                }
                end={<Button onClick={() => allow(b)}>{t("gs.allowAgain")}</Button>}
              />
            ))}
            {more ? (
              <Row
                tone="accent"
                label={t("perm.loadMore")}
                disabled={busy}
                onClick={() => void load(bans.at(-1)!.createdAt)}
              />
            ) : null}
          </RowGroup>
        </>
      )}
    </Page>
  )
}
