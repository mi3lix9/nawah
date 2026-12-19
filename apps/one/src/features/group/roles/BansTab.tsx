// Group settings › Bans: who is banned, newest first, a page at a time, each with Unban. Needs BanMembers.
import { type GroupView, knownName, removeBan, rowTime, setBans } from "@nawah/client"
import type { GroupBan } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { Button, Icon, useToast } from "../../../ui/index.ts"
import { SettingsGroup, SettingsRow } from "../../settings/parts.tsx"
import { Muted } from "./parts.tsx"

const PAGE = 50

/** Names of members banned from this app, since a banned member is no longer in any list the store holds. */
export const bannedNames = new Map<string, string>()

export const BansTab = ({ view }: { view: GroupView }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const groupId = view.group.id
  const bans = store.bans[groupId]
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const load = (before: number | null) => {
    setBusy(true)
    return session
      .call("groups.bans", { groupId: groupId as never, before, limit: PAGE })
      .then(
        (page) => {
          session.update((s) => setBans(s, groupId, page, before !== null))
          setMore(page.length === PAGE)
        },
        (e: Error) => toast(e.message),
      )
      .finally(() => setBusy(false))
  }
  useEffect(() => {
    void load(null)
  }, [session, groupId])
  const unban = (b: GroupBan) =>
    session.call("groups.unban", { groupId: groupId as never, memberId: b.memberId }).then(
      () => session.update((s) => removeBan(s, groupId, b.memberId)),
      (e: Error) => toast(e.message),
    )
  const nameOf = (id: string) => bannedNames.get(id) ?? knownName(store, id) ?? t("perm.someone")
  if (!bans) return <Muted>{t("common.loading")}</Muted>
  if (bans.length === 0)
    return (
      <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-[var(--muted)]">
        <Icon name="ban" size={28} />
        <p className="text-sm">{t("perm.noBans")}</p>
      </div>
    )
  const now = Date.now()
  return (
    <>
      <SettingsGroup label={t("perm.tab.bans")}>
        {bans.map((b) => (
          <SettingsRow
            key={b.memberId}
            icon="ban"
            ariaLabel={nameOf(b.memberId)}
            label={<span dir="auto">{nameOf(b.memberId)}</span>}
            sub={[
              t("perm.bannedBy", { name: nameOf(b.by), time: rowTime(b.createdAt, now) }),
              b.reason ? ` · ${b.reason}` : "",
            ].join("")}
            trailing={
              <Button variant="secondary" className="h-8 px-3" onClick={() => void unban(b)}>
                {t("perm.unban")}
              </Button>
            }
          />
        ))}
      </SettingsGroup>
      {more ? (
        <Button variant="ghost" disabled={busy} onClick={() => void load(bans.at(-1)!.createdAt)}>
          {t("perm.loadMore")}
        </Button>
      ) : null}
    </>
  )
}
