// The list of Group settings: who the Group is, what I do most, and every page by name. With one pane a page itself;
// beside a page it fills the list pane.
import { can, homeRowRef, isWorkspace, type MuteFor, rowMuted } from "@nawah/client"
import { type GroupId, isBotMember } from "@nawah/contracts"
import { formatNumber } from "@nawah/ui/i18n"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { goHome, groupSettingsHref, leaveGroupSettings, useAppRoute } from "../../../app/nav.ts"
import { useShell } from "../../../app/shellContext.ts"
import { openSheet } from "../../../app/ui.ts"
import { t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import {
  cn,
  Confirm,
  Empty,
  Icon,
  type IconName,
  Menu,
  PageHeader,
  press,
  Row,
  RowGroup,
  SearchPill,
  Section,
  useToast,
} from "../../../ui/index.ts"
import { useFolderActions } from "../../folders/actions.ts"
import { GroupAvatar } from "../../shell/avatars.tsx"
import { openComposer } from "../../stories/data.ts"
import { isOwner, mayLeave, pagesFor } from "./pagesList.ts"
import { memberCount } from "../say.ts"
import { Loading, Offline } from "./Page.tsx"
import { useRoles } from "../useRoles.ts"

const TILE = cn(
  "flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-control bg-bubble px-2 py-2 text-center text-meta font-semibold text-accent-text",
  press,
)
const Face = ({ icon, label }: { icon: IconName; label: string }) => (
  <>
    <Icon name={icon} size={20} />
    <span className="wrap-anywhere">{label}</span>
  </>
)

const MUTES: ReadonlyArray<MuteFor> = ["1h", "8h", "1d", "7d", "forever"]

/** Mute, for how long; or the way back. Nothing for a Group that isn't in my list. */
const MuteTile = ({ groupId }: { groupId: GroupId }) => {
  const { store } = useSessionState()
  const { mute } = useFolderActions()
  const chat = { _tag: "Group", id: groupId } as const
  const row = store.home.find((r) => homeRowRef(r).id === groupId)
  if (!row) return null
  if (rowMuted(row, Date.now()))
    return (
      <button type="button" className={TILE} onClick={() => void mute(chat, null)}>
        <Face icon="bell" label={t("gs.unmute")} />
      </button>
    )
  return (
    <Menu
      label={t("gs.muteTitle")}
      items={MUTES.map((value) => ({ value, label: t(`mute.${value}`) }))}
      onPick={(v) => void mute(chat, v as MuteFor)}
      trigger={
        <button type="button" className={TILE}>
          <Face icon="bellOff" label={t("gs.mute")} />
        </button>
      }
    />
  )
}

export const GroupNav = ({ groupId }: { groupId: string }) => {
  const session = useSession()
  const { store } = useSessionState()
  const { single } = useShell()
  const route = useAppRoute()
  const toast = useToast()
  const roles = useRoles(groupId)
  const [find, setFind] = useState("")
  const [leaving, setLeaving] = useState(false)
  const view = store.groups[groupId]
  const open = route._tag === "GroupSettings" && !single ? (route.page ?? "members") : null
  const list = useRef<HTMLDivElement>(null)
  const ready = view !== undefined
  const named = route._tag === "GroupSettings" && route.page !== null
  // The open page's row is in sight, also when a link opened it. Without a page the list starts at its top.
  useEffect(() => {
    if (open && named && ready) list.current?.querySelector?.("[aria-current]")?.scrollIntoView?.({ block: "nearest" })
  }, [open, named, ready])
  const top: ReactNode = <PageHeader title={t("gs.settings")} onBack={() => leaveGroupSettings(groupId)} />
  if (!view)
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {top}
        <div className="px-3">
          <Loading />
        </div>
      </div>
    )
  const bots = view.members.filter((m) => isBotMember(m.memberId)).length
  const people = view.members.length - bots
  const values = {
    members: view.members.length,
    roles: roles.length > 1 ? roles.length - 1 : null,
    rooms: view.rooms.length,
    bots: bots || null,
  } as Record<string, number | null | undefined>
  const shown = pagesFor(view, store, find, t)
  const owner = isOwner(view)
  const leaves = mayLeave(view, store)
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {top}
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-column flex-col gap-2 px-3 pb-8">
          <Offline />
          {find === "" ? (
            <>
              <div className="flex flex-col items-center gap-1 pb-3 text-center">
                <GroupAvatar group={view.group} size={72} />
                <h2 dir="auto" className="m-0 pt-2 text-title leading-tight font-bold wrap-anywhere">
                  {view.group.name}
                </h2>
                <p className="m-0 text-sub text-muted">{memberCount(people, bots)}</p>
              </div>
              <div className="flex gap-2 pb-1">
                {can(view.myPermissions, "CreateInvites") || can(view.myPermissions, "AddBots") ? (
                  <button type="button" className={TILE} onClick={() => openSheet({ _tag: "AddMembers", groupId })}>
                    <Face icon="userPlus" label={t("gs.invite")} />
                  </button>
                ) : null}
                <MuteTile groupId={view.group.id} />
                {can(view.myPermissions, "ManageGroup") && store.server.rules.stories ? (
                  <button type="button" className={TILE} onClick={() => openComposer(groupId)}>
                    <Face icon="camera" label={t("gs.story")} />
                  </button>
                ) : null}
              </div>
            </>
          ) : null}
          <SearchPill label={t("gs.search")} value={find} onChange={setFind} />
          {shown.map(({ title, pages }) => (
            <Section key={title} title={t(title)}>
              <RowGroup>
                {pages.map((p) => (
                  <Row
                    key={p.page}
                    icon={p.icon}
                    label={t(p.label)}
                    {...(p.sub ? { sub: t(p.sub) } : {})}
                    value={values[p.page] ? formatNumber(values[p.page]!) : ""}
                    href={groupSettingsHref(groupId, p.page)}
                    current={open === p.page || (open === "sections" && p.page === "rooms")}
                  />
                ))}
              </RowGroup>
            </Section>
          ))}
          {shown.length === 0 ? <Empty icon="search" title={t("gs.nothing")} text={t("gs.tryAnother")} /> : null}
          {find !== "" ? null : owner || leaves ? (
            <Section {...(owner ? { hint: t("gs.ownerLeaves") } : {})}>
              <RowGroup>
                {owner ? (
                  <Row
                    icon="userCheck"
                    label={t("gs.handover")}
                    href={groupSettingsHref(groupId, "handover")}
                    current={open === "handover"}
                  />
                ) : null}
                {leaves ? (
                  <Row icon="logout" tone="danger" label={t("gs.leave")} onClick={() => setLeaving(true)} />
                ) : null}
              </RowGroup>
            </Section>
          ) : isWorkspace(store) ? (
            <p className="m-0 px-3 text-meta text-muted">{t("gs.leaveWorkspace")}</p>
          ) : null}
        </div>
      </div>
      <Confirm
        open={leaving}
        onClose={() => setLeaving(false)}
        title={t("gs.leaveTitle")}
        text={t("gs.leaveText")}
        action={t("gs.leave")}
        onConfirm={() =>
          session.call("groups.leave", { groupId: view.group.id }).then(goHome, (e: Error) => toast(e.message))
        }
      />
    </div>
  )
}
