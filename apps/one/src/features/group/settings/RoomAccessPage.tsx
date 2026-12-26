// Who can see a Room: the whole Group, or only the roles and people picked here.
import {
  can,
  type GroupView,
  letIn,
  letOut,
  myTopPosition,
  openToAll,
  openToSome,
  roomAccess,
  topPositionOf,
} from "@nawah/client"
import type { OverwriteScope } from "@nawah/contracts"
import { useState } from "react"
import { t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { Button, IconButton, Row, RowGroup, Segmented, Sheet } from "../../../ui/index.ts"
import { MemberFace } from "../MemberFace.tsx"
import { useRoomActions } from "../roomActions.ts"
import { RoleDot } from "../RoleDot.tsx"
import { useRoles } from "../useRoles.ts"
import { Lead, Page, Waiting } from "./Page.tsx"
import { PeoplePick, useMembersById } from "./PeoplePick.tsx"
import { RoomGone } from "./RoomPage.tsx"
import { useOverwrites } from "./useOverwrites.ts"

export const RoomAccessPage = ({ view, roomId }: { view: GroupView; roomId: string }) => {
  const scope = { kind: "room", id: roomId } as OverwriteScope
  const { store } = useSessionState()
  const act = useRoomActions(view.group.id)
  const roles = useRoles(view.group.id)
  const { rows, ready, failed, retry } = useOverwrites(scope)
  const { rows: people } = useMembersById(
    view,
    rows.flatMap((r) => (r.target.kind === "member" ? [r.target.id as string] : [])),
  )
  const [adding, setAdding] = useState(false)
  const everyone = roles.find((r) => r.everyone)
  if (!view.rooms.some((r) => r.room.id === roomId)) return <RoomGone view={view} />
  if (!ready || !everyone)
    return (
      <Page title={t("gs.whoSeesRow")} nested>
        <Waiting failed={failed} title={t("gs.permsFailed")} retry={retry} />
      </Page>
    )
  const { some, who } = roomAccess(rows, everyone.id)
  const has = (kind: string, id: string) => who.some((w) => w.kind === kind && w.id === id)
  /** Closing it keeps out everyone, me too, unless my role lets me do everything. */
  const closes = can(view.myPermissions, "Administrator")
  const top = myTopPosition(store, view.group.id)
  const above = (memberId: string) => topPositionOf(store, view.group.id, memberId) >= top
  const out = (kind: "role" | "member", id: string, name: string) => (
    <IconButton
      label={`${t("gs.remove")}: ${name}`}
      icon="close"
      onClick={() => void act.setAccess(scope, letOut(rows, { kind, id }))}
    />
  )
  return (
    <Page title={t("gs.whoSeesRow")} nested>
      {closes || some ? (
        <Segmented
          label={t("gs.whoSeesRow")}
          value={some ? "some" : "all"}
          options={[
            { value: "all", label: t("gs.seeAll") },
            { value: "some", label: t("gs.seeSome") },
          ]}
          onPick={(v) =>
            (v === "some") !== some &&
            void act.setAccess(scope, (v === "some" ? openToSome : openToAll)(rows, everyone.id))
          }
        />
      ) : null}
      <div className="pt-2">
        <Lead>{t(some ? "gs.seeSomeText" : "gs.seeAllText")}</Lead>
        {closes || some ? null : <Lead>{t("gs.cantClose", { flag: t("perm.flag.Administrator") })}</Lead>}
      </div>
      {some ? (
        <RowGroup>
          <Row icon="shield" label={t("gs.ownerAndAdmins")} value={t("gs.always")} />
          {roles
            .filter((r) => has("role", r.id))
            .map((r) => (
              <Row
                key={r.id}
                lead={<RoleDot role={r} />}
                label={<bdi>{r.name}</bdi>}
                {...(r.position < top ? { end: out("role", r.id, r.name) } : {})}
              />
            ))}
          {people
            .filter((m) => has("member", m.id))
            .map((m) =>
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
                  end={out("member", m.id, m.name)}
                />
              ),
            )}
          <Row icon="plus" tone="accent" label={t("gs.addWho")} onClick={() => setAdding(true)} />
        </RowGroup>
      ) : null}
      <Sheet
        open={adding}
        onCancel={() => setAdding(false)}
        label={t("gs.addWho")}
        title={t("gs.addWho")}
        className="md:max-w-105"
        foot={
          <Button variant="main" wide onClick={() => setAdding(false)}>
            {t("gs.done")}
          </Button>
        }
      >
        <div className="px-3">
          <PeoplePick
            view={view}
            roles={roles.filter((r) => !r.everyone && r.position < top)}
            keep={(m) => m.id !== view.me.memberId && !above(m.id)}
            picked={has}
            onToggle={(kind, id, on) => void act.setAccess(scope, (on ? letIn : letOut)(rows, { kind, id }))}
          />
        </div>
      </Sheet>
    </Page>
  )
}
