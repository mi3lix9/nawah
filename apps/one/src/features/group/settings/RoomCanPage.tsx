// What people can do in one Room, or in the Rooms of a Section: the Group's answer for each permission, and a different
// one where it is wanted.
import {
  accessRow,
  type AccessLayers,
  type AccessTarget,
  can,
  canEditRole,
  type GroupView,
  mayWith,
  memberOf,
  myTopPosition,
  type OverwriteState,
  overwriteState,
  topPositionOf,
  withOverwriteState,
} from "@nawah/client"
import type { OverwriteScope, Permission } from "@nawah/contracts"
import { useState } from "react"
import { t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { apart, Button, Chip, Choice, Icon, Row, RowGroup, Sheet } from "../../../ui/index.ts"
import { useRoomActions } from "../roomActions.ts"
import { useSight } from "../sight.tsx"
import { useRoles } from "../useRoles.ts"
import { flagWords, ROOM_CAN } from "./flags.ts"
import { Lead, Page, Waiting } from "./Page.tsx"
import { PeoplePick, useMembersById } from "./PeoplePick.tsx"
import { RoomGone } from "./RoomPage.tsx"
import { sectionScope, useOverwrites } from "./useOverwrites.ts"

type Target = AccessTarget
const same = (a: Target, b: Target) => a.kind === b.kind && a.id === b.id

export const RoomCanPage = ({ view, scope }: { view: GroupView; scope: OverwriteScope }) => {
  const { store } = useSessionState()
  const groupId = view.group.id
  const act = useRoomActions(groupId)
  const roles = useRoles(groupId)
  const sight = useSight(view)
  const { rows, ready: own, failed, retry } = useOverwrites(view, scope)
  // A Room starts from what its Section says.
  const above = scope.kind === "room" ? view.rooms.find((r) => r.room.id === scope.id)?.room.sectionId : null
  const parent = useOverwrites(view, above ? sectionScope(above) : null)
  const ready = own && (!above || parent.ready)
  const [picked, setPicked] = useState<Target | null>(null)
  const [extra, setExtra] = useState<ReadonlyArray<Target>>([])
  const { rows: people } = useMembersById(
    view,
    [...rows.map((r) => r.target as Target), ...extra].flatMap((x) => (x.kind === "member" ? [x.id] : [])),
  )
  const [adding, setAdding] = useState(false)
  const [flag, setFlag] = useState<(typeof ROOM_CAN)[number] | null>(null)
  const [lastFlag, setLastFlag] = useState<(typeof ROOM_CAN)[number]>("ViewRoom")
  if (flag !== null && flag !== lastFlag) setLastFlag(flag)
  const section = scope.kind === "section"
  const there = section ? view.sections.some((s) => s.id === scope.id) : view.rooms.some((r) => r.room.id === scope.id)
  if (!there) return <RoomGone view={view} section={section} />
  const everyone = roles.find((r) => r.everyone)
  if (!ready || !everyone)
    return (
      <Page title={t("gs.roomCan")} nested>
        <Waiting
          failed={failed || parent.failed}
          title={t("gs.permsFailed")}
          retry={() => {
            retry()
            if (above) parent.retry()
          }}
        />
      </Page>
    )
  const all: Target = { kind: "role", id: everyone.id }
  const targets = [...rows.map((r) => r.target as Target), ...extra].reduce<ReadonlyArray<Target>>(
    (list, x) => (list.some((y) => same(x, y)) ? list : [...list, x]),
    [all],
  )
  const now = targets.find((x) => picked && same(x, picked)) ?? all
  const nameOf = (x: Target) =>
    x.kind === "role"
      ? same(x, all)
        ? t("gs.everyone")
        : (roles.find((r) => r.id === x.id)?.name ?? "")
      : (people.find((m) => m.id === x.id)?.name ?? t("gs.someone"))
  const role = now.kind === "role" ? roles.find((r) => r.id === now.id) : undefined
  const editable =
    can(view.myPermissions, "ManageRoles") &&
    (role ? canEditRole(store, groupId, role) : topPositionOf(store, groupId, now.id) < myTopPosition(store, groupId))
  const held = role ? [role.id as string] : (memberOf(store, groupId, now.id)?.roleIds ?? [])
  const row = rows.find((r) => same(r.target as Target, now))
  const mine = view.rooms.find((r) => r.room.id === scope.id)?.myPermissions ?? view.myPermissions
  /** Without a row of their own here: what the Group, the Section and the rows of the others give. */
  const others: AccessLayers = [parent.rows, rows.filter((r) => !same(r.target, now))]
  const who = { roleIds: same(now, all) ? [] : held, ...(now.kind === "member" ? { memberId: now.id } : {}) }
  const answer = (f: Permission) => t(mayWith(roles, others, who, f) ? "gs.yes" : "gs.no")
  const set = (f: Permission, state: OverwriteState) => {
    const change = (list: typeof rows) => ({
      target: now as never,
      ...withOverwriteState(accessRow(list, now), f, state),
    })
    const run = () => void act.setAccess(scope, change)
    if (f !== "ViewRoom") return run()
    sight.ask(
      { _tag: "Row", scope, make: (layers) => change(layers.at(-1)!) },
      { title: t("gs.sight.title"), action: t("gs.sight.do"), run },
    )
  }
  /** Closing a Room to everyone also closes it to me, unless I can do everything. */
  const locked = (f: Permission) =>
    f === "ViewRoom" &&
    same(now, all) &&
    !can(view.myPermissions, "Administrator") &&
    mayWith(roles, [parent.rows, rows], { roleIds: [] }, f)
  const here = (state: OverwriteState) => t(state === "allow" ? "gs.yesHere" : "gs.noHere")
  return (
    <Page title={t("gs.roomCan")} nested>
      <Lead>{t(section ? "gs.sectionCanLead" : "gs.roomCanLead")}</Lead>
      <div role="group" aria-label={t("gs.forWhom")} className="flex flex-wrap gap-2 px-1">
        {targets.map((x) => (
          <Chip key={`${x.kind}:${x.id}`} label={nameOf(x)} on={same(x, now)} onClick={() => setPicked(x)} />
        ))}
        <Chip label={t("gs.add")} icon="plus" on={false} onClick={() => setAdding(true)} />
      </div>
      {editable ? null : (
        <p className="m-0 flex items-center gap-2 rounded-control bg-field px-3 py-2 text-sub text-ink">
          <Icon name="lock" size={18} className="text-ink-2" />
          <span className="min-w-0 flex-1">{t("gs.higherTarget")}</span>
        </p>
      )}
      <RowGroup label={nameOf(now)}>
        {ROOM_CAN.map((f) => {
          const state = overwriteState(row, f)
          return (
            <Row
              key={f}
              {...flagWords(f)}
              value={
                state === "inherit" ? answer(f) : <span className="font-semibold text-accent-text">{here(state)}</span>
              }
              {...(editable ? { onClick: () => setFlag(f) } : {})}
            />
          )
        })}
      </RowGroup>
      <Sheet
        open={flag !== null}
        onCancel={() => setFlag(null)}
        label={flagWords(lastFlag).label}
        title={flagWords(lastFlag).label}
        className="md:max-w-90"
      >
        <div className="flex flex-col gap-2 px-3 pb-4">
          <p className="m-0 px-1 text-sub text-ink-2">
            <bdi>{apart(nameOf(now))}</bdi>
            {` · ${t(section ? "gs.inThisSection" : "gs.inThisRoom")}`}
          </p>
          <Choice
            className="bg-field"
            label={flagWords(lastFlag).label}
            value={overwriteState(row, lastFlag)}
            options={[
              {
                value: "inherit",
                label: t(parent.rows.length > 0 ? "gs.sameAsSection" : "gs.sameAsGroup"),
                sub: t("gs.sameIs", { answer: answer(lastFlag) }),
              },
              // I can only allow what I may do here myself.
              ...(mine.includes(lastFlag) || overwriteState(row, lastFlag) === "allow"
                ? [{ value: "allow" as const, label: t("gs.yesHere") }]
                : []),
              ...(locked(lastFlag) ? [] : [{ value: "deny" as const, label: t("gs.noHere") }]),
            ]}
            onPick={(state) => {
              setFlag(null)
              set(lastFlag, state)
            }}
          />
          {locked(lastFlag) ? (
            <p className="m-0 px-1 text-meta text-muted">{t("gs.cantClose", { flag: t("perm.flag.Administrator") })}</p>
          ) : null}
        </div>
      </Sheet>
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
            roles={roles.filter(
              (r) => !r.everyone && !rows.some((x) => same(x.target as Target, { kind: "role", id: r.id })),
            )}
            keep={(m) => !rows.some((x) => same(x.target as Target, { kind: "member", id: m.id }))}
            picked={(kind, id) => extra.some((x) => same(x, { kind, id }))}
            onToggle={(kind, id, on) => {
              setExtra(on ? [...extra, { kind, id }] : extra.filter((x) => !same(x, { kind, id })))
              if (on) setPicked({ kind, id })
            }}
          />
        </div>
      </Sheet>
      {sight.dialog}
    </Page>
  )
}
