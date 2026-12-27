// Who can see a Room: the whole Group, or only the roles and people picked here or let in by its Section.
import {
  type AccessTarget,
  can,
  type GroupView,
  mayWith,
  memberOf,
  myTopPosition,
  roomSight,
  topPositionOf,
  withSight,
} from "@nawah/client"
import type { Room } from "@nawah/contracts"
import { useState } from "react"
import { iso, t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { Button, IconButton, Row, RowGroup, Segmented, Sheet } from "../../../ui/index.ts"
import { MemberFace } from "../MemberFace.tsx"
import { useRoomActions } from "../roomActions.ts"
import { RoleDot } from "../RoleDot.tsx"
import { useSight } from "../sight.tsx"
import { useRoles } from "../useRoles.ts"
import { Lead, Page, Waiting } from "./Page.tsx"
import { PeoplePick, useMembersById } from "./PeoplePick.tsx"
import { RoomGone } from "./RoomPage.tsx"
import { roomScope, useLayers } from "./useOverwrites.ts"

export const RoomAccessPage = ({ view, roomId }: { view: GroupView; roomId: string }) => {
  const room = view.rooms.find((r) => r.room.id === roomId)?.room
  return room ? <Access view={view} room={room} /> : <RoomGone view={view} />
}

const Access = ({ view, room }: { view: GroupView; room: Room }) => {
  const groupId = view.group.id
  const scope = roomScope(room.id)
  const { store } = useSessionState()
  const act = useRoomActions(groupId)
  const sight = useSight(view)
  const roles = useRoles(groupId)
  const { layers, ready, failed, retry } = useLayers(view, room)
  const rolesOf = (id: string) => memberOf(store, groupId, id)?.roleIds ?? []
  const { all, ...own } = roomSight(roles, layers, rolesOf)
  const { rows: people } = useMembersById(view, own.members)
  const [adding, setAdding] = useState(false)
  const [picked, setPicked] = useState<ReadonlyArray<AccessTarget>>([])
  const everyone = roles.find((r) => r.everyone)
  if (!ready || !everyone)
    return (
      <Page title={t("gs.whoSeesRow")} nested>
        <Waiting failed={failed} title={t("gs.permsFailed")} retry={retry} />
      </Page>
    )
  /** Closing it keeps out everyone, me too, unless my role lets me do everything. */
  const closes = can(view.myPermissions, "Administrator")
  const top = myTopPosition(store, groupId)
  const above = (memberId: string) => topPositionOf(store, groupId, memberId) >= top
  const set = (target: AccessTarget, see: boolean) =>
    void act.setAccess(scope, (rows) => withSight(roles, [layers[0]!, rows], everyone.id, target, see))
  const ask = (target: AccessTarget, see: boolean, action: string) =>
    sight.ask(
      { _tag: "Row", scope, make: (now) => withSight(roles, now, everyone.id, target, see) },
      { title: t("gs.sight.title"), action, run: () => set(target, see) },
    )
  const out = (target: AccessTarget, name: string) => (
    <IconButton label={`${t("gs.remove")}: ${name}`} icon="close" onClick={() => ask(target, false, t("gs.remove"))} />
  )
  const inside = (kind: string, id: string) => !all && own[kind === "role" ? "roles" : "members"].includes(id)
  /** Whoever sees it already isn't offered: let in here, by the Section or by a role that can do everything. */
  const sees = (roleIds: ReadonlyArray<string>, memberId?: string) =>
    mayWith(roles, layers, { roleIds, ...(memberId ? { memberId } : {}) }, "ViewRoom")
  const isPicked = (kind: string, id: string) => picked.some((x) => x.kind === kind && x.id === id)
  const close = () => {
    setAdding(false)
    setPicked([])
  }
  const names = [...roles.flatMap((r) => (own.roles.includes(r.id) ? [r.name] : [])), ...people.map((m) => m.name)].map(
    iso,
  )
  return (
    <Page title={t("gs.whoSeesRow")} nested>
      {closes || !all ? (
        <Segmented
          label={t("gs.whoSeesRow")}
          value={all ? "all" : "some"}
          options={[
            { value: "all", label: t("gs.seeAll") },
            { value: "some", label: t("gs.seeSome") },
          ]}
          onPick={(v) => (v === "all") !== all && ask({ kind: "role", id: everyone.id }, v === "all", t("gs.sight.do"))}
        />
      ) : null}
      <div className="pt-2">
        <Lead>{t(all ? "gs.seeAllText" : "gs.seeSomeText")}</Lead>
        {all && names.length > 0 ? <Lead>{t("gs.seeAllBut", { who: names.join(" · ") })}</Lead> : null}
        {closes || !all ? null : <Lead>{t("gs.cantClose", { flag: t("perm.flag.Administrator") })}</Lead>}
      </div>
      {all ? null : (
        <RowGroup>
          <Row icon="shield" label={t("gs.ownerAndAdmins")} value={t("gs.always")} />
          {roles
            .filter((r) => inside("role", r.id))
            .map((r) => (
              <Row
                key={r.id}
                lead={<RoleDot role={r} />}
                label={<bdi>{r.name}</bdi>}
                {...(r.position < top ? { end: out({ kind: "role", id: r.id }, r.name) } : {})}
              />
            ))}
          {people.map((m) =>
            m.id === view.me.memberId || above(m.id) ? (
              <Row
                key={m.id}
                lead={<MemberFace m={m} size={36} plain />}
                label={<bdi>{m.name}</bdi>}
                value={m.id === view.me.memberId ? t("gs.you") : ""}
              />
            ) : (
              <Row
                key={m.id}
                lead={<MemberFace m={m} size={36} plain />}
                label={<bdi>{m.name}</bdi>}
                end={out({ kind: "member", id: m.id }, m.name)}
              />
            ),
          )}
          <Row icon="plus" tone="accent" label={t("gs.addWho")} onClick={() => setAdding(true)} />
        </RowGroup>
      )}
      <Sheet
        open={adding}
        onCancel={close}
        label={t("gs.addWho")}
        title={t("gs.addWho")}
        className="md:max-w-105"
        foot={
          <>
            <p className="m-0 px-1 pb-2 text-center text-meta text-muted">{t("gs.letInText")}</p>
            <Button
              variant="main"
              wide
              disabled={picked.length === 0}
              onClick={() => {
                for (const x of picked) set(x, true)
                close()
              }}
            >
              {t("gs.letIn")}
            </Button>
          </>
        }
      >
        <div className="px-3">
          <PeoplePick
            view={view}
            roles={roles.filter((r) => !r.everyone && r.position < top && !sees([r.id]))}
            keep={(m) => m.id !== view.me.memberId && !above(m.id) && !sees(rolesOf(m.id), m.id)}
            picked={isPicked}
            onToggle={(kind, id, on) =>
              setPicked((list) => (on ? [...list, { kind, id }] : list.filter((x) => x.kind !== kind || x.id !== id)))
            }
          />
        </div>
      </Sheet>
      {sight.dialog}
    </Page>
  )
}
