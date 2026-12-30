// The list of Group settings: who the Group is, what I do most, and every page by name. With one pane a page itself;
// beside a page it fills the list pane.
import { can, canReport, isCapped, isHomeGroup } from "@nawah/client"
import { type GroupId, isBotMember } from "@nawah/contracts"
import { formatNumber } from "@nawah/ui/i18n"
import { type ReactNode, useRef, useState } from "react"
import { goHome, groupSettingsHref, leaveGroupSettings, useAppRoute } from "../../../app/nav.ts"
import { useShell } from "../../../app/shellContext.ts"
import { openSheet } from "../../../app/ui.ts"
import { iso, t } from "../../../i18n.ts"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import {
  cn,
  Confirm,
  Empty,
  Icon,
  type IconName,
  PageHeader,
  press,
  Row,
  RowGroup,
  SearchPill,
  Section,
  useToast,
  useRowInSight,
} from "../../../ui/index.ts"
import { Places, useFoundPlaces } from "../../shell/Places.tsx"
import { GroupAvatar } from "../../shell/avatars.tsx"
import { MyPhotoButton } from "../../settings/AccountSheet.tsx"
import { openReport } from "../../reports/open.ts"
import { openComposer } from "../../stories/data.ts"
import { isOwner, mayLeave, pagesFor } from "./pagesList.ts"
import { useDeleteGroup } from "../deleted.ts"
import { MuteSheet, useNotify } from "../MuteSheet.tsx"
import { useMemberTotal } from "../members.ts"
import { addWords, memberCount } from "../say.ts"
import { Offline, WaitingGroup } from "./Page.tsx"
import { useRoles } from "../useRoles.ts"

const TILE = cn(
  "flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-control bg-bubble px-2 py-2 text-center text-headsub font-semibold text-accent-text",
  press,
)
const Face = ({ icon, label }: { icon: IconName; label: string }) => (
  <>
    <Icon name={icon} size={20} />
    <span className="wrap-anywhere">{label}</span>
  </>
)

/** Mute, for how long and how much it tells me; or the way back. */
const MuteTile = ({ groupId }: { groupId: GroupId }) => {
  const notify = useNotify(groupId)
  const [open, setOpen] = useState(false)
  if (!notify) return null
  return (
    <>
      <button type="button" className={TILE} onClick={() => (notify.muted ? notify.mute(null) : setOpen(true))}>
        <Face icon={notify.muted ? "bell" : "bellOff"} label={t(notify.muted ? "gs.unmute" : "gs.mute")} />
      </button>
      <MuteSheet groupId={groupId} open={open} onClose={() => setOpen(false)} />
    </>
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
  const [deleting, setDeleting] = useState(false)
  const { remove } = useDeleteGroup()
  const places = useFoundPlaces(find)
  const view = store.groups[groupId]
  const total = useMemberTotal(view)
  const open = route._tag === "GroupSettings" && !single ? (route.page ?? "members") : null
  const list = useRef<HTMLDivElement>(null)
  const ready = view !== undefined
  const named = route._tag === "GroupSettings" && route.page !== null
  // The open page's row is in sight, also when a link opened it. Without a page the list starts at its top.
  useRowInSight(list, named && ready ? open : null)
  const top: ReactNode = (
    <PageHeader title={t("gs.settings")} onBack={() => leaveGroupSettings(groupId)} end={<MyPhotoButton />} />
  )
  if (!view)
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {top}
        <div className="flex min-h-0 flex-1 flex-col gap-2 px-3">
          <Offline />
          <WaitingGroup groupId={groupId} />
        </div>
      </div>
    )
  const bots = view.members.filter((m) => isBotMember(m.memberId)).length
  const capped = isCapped(view)
  const people = view.members.length - bots
  const values = {
    members: total,
    roles: roles.length > 1 ? roles.length - 1 : null,
    rooms: view.rooms.length,
    bots: capped ? null : bots || null,
  } as Record<string, number | null | undefined>
  const shown = pagesFor(view, store, find, t)
  const owner = isOwner(view)
  const leaves = mayLeave(view, store)
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {top}
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-column flex-col gap-2 px-3 pb-8">
          {single ? <Offline /> : null}
          {find === "" ? (
            <>
              <div className="flex flex-col items-center gap-1 pb-3 text-center">
                <GroupAvatar group={view.group} size={72} />
                <h2 dir="auto" className="m-0 pt-2 text-title leading-tight font-bold wrap-anywhere">
                  {view.group.name}
                </h2>
                <p className="m-0 text-sub text-muted">
                  {capped ? (total === null ? "" : memberCount(total, 0)) : memberCount(people, bots)}
                </p>
              </div>
              <div className="flex gap-2 pb-1">
                {can(view.myPermissions, "CreateInvites") || can(view.myPermissions, "AddBots") ? (
                  <button type="button" className={TILE} onClick={() => openSheet({ _tag: "AddMembers", groupId })}>
                    <Face icon="userPlus" label={addWords(store, groupId)} />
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
          {places.length > 0 ? <Places places={places} query={find.trim()} onGo={() => setFind("")} /> : null}
          {shown.length + places.length === 0 ? (
            <Empty icon="search" title={t("gs.nothing")} text={t("gs.tryAnother")} />
          ) : null}
          {find === "" && canReport(store, view.group.ownerId) ? (
            <RowGroup>
              <Row
                icon="flag"
                tone="danger"
                label={t("report.do")}
                onClick={() => openReport({ kind: "group", id: view.group.id })}
              />
            </RowGroup>
          ) : null}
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
                {owner && !isHomeGroup(store, groupId) ? (
                  <Row icon="trash" tone="danger" label={t("gs.deleteGroup")} onClick={() => setDeleting(true)} />
                ) : null}
                {leaves ? (
                  <Row icon="logout" tone="danger" label={t("gs.leave")} onClick={() => setLeaving(true)} />
                ) : null}
              </RowGroup>
            </Section>
          ) : isHomeGroup(store, groupId) ? (
            <p className="m-0 px-3 text-meta text-muted">{t("gs.leaveWorkspace")}</p>
          ) : null}
        </div>
      </div>
      <Confirm
        open={deleting}
        onClose={() => setDeleting(false)}
        title={t("gs.deleteGroupTitle", { name: iso(view.group.name) })}
        text={capped ? t("gs.deleteGroupTextAll") : t("gs.deleteGroupText", { count: people })}
        action={t("gs.deleteGroup")}
        icon="trash"
        onConfirm={() => void remove(groupId)}
      />
      <Confirm
        open={leaving}
        onClose={() => setLeaving(false)}
        title={t("gs.leaveTitle")}
        text={t("gs.leaveText")}
        action={t("gs.leave")}
        icon="logout"
        onConfirm={() =>
          session.call("groups.leave", { groupId: view.group.id }).then(goHome, (e: Error) => toast(e.message))
        }
      />
    </div>
  )
}
