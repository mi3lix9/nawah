// What people can do in one Room, or in the Rooms of a Section: the Group's answer for each permission, and a different
// one where it is wanted.
import {
  can,
  canEditRole,
  type GroupView,
  myTopPosition,
  type OverwriteState,
  overwriteState,
  topPositionOf,
  withOverwriteState,
} from "@nawah/client"
import type { OverwriteScope, Permission, Role } from "@nawah/contracts"
import { useState } from "react"
import { t } from "../../../i18n.ts"
import { useSessionState } from "../../../session/provider.tsx"
import { Button, Chip, Choice, Icon, Row, RowGroup, Sheet } from "../../../ui/index.ts"
import { useRoomActions } from "../roomActions.ts"
import { useRoles } from "../useRoles.ts"
import { flagWords, ROOM_CAN } from "./flags.ts"
import { Lead, Page, Waiting } from "./Page.tsx"
import { PeoplePick, useMembersById } from "./PeoplePick.tsx"
import { RoomGone } from "./RoomPage.tsx"
import { useOverwrites } from "./useOverwrites.ts"

type Target = { readonly kind: "role" | "member"; readonly id: string }
const same = (a: Target, b: Target) => a.kind === b.kind && a.id === b.id

/** What the Group's roles say: for a role what everyone may and itself adds, for a person all their roles. */
const inGroup = (roles: ReadonlyArray<Role>, held: ReadonlyArray<string>, flag: Permission) =>
  roles.some(
    (r) =>
      (r.everyone || held.includes(r.id)) && (r.permissions.includes(flag) || r.permissions.includes("Administrator")),
  )

export const RoomCanPage = ({ view, scope }: { view: GroupView; scope: OverwriteScope }) => {
  const { store } = useSessionState()
  const groupId = view.group.id
  const act = useRoomActions(groupId)
  const roles = useRoles(groupId)
  const { rows, ready, failed, retry } = useOverwrites(scope)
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
        <Waiting failed={failed} title={t("gs.permsFailed")} retry={retry} />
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
  const held = role ? [role.id as string] : (view.members.find((m) => m.memberId === now.id)?.roleIds ?? [])
  const row = rows.find((r) => same(r.target as Target, now))
  const mine = view.rooms.find((r) => r.room.id === scope.id)?.myPermissions ?? view.myPermissions
  const answer = (f: Permission) => t(inGroup(roles, held, f) ? "gs.yes" : "gs.no")
  const set = (f: Permission, state: OverwriteState) =>
    void act.setAccess(scope, { target: now as never, ...withOverwriteState(row, f, state) })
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
            <bdi>{nameOf(now)}</bdi>
            {` · ${t(section ? "gs.inThisSection" : "gs.inThisRoom")}`}
          </p>
          <Choice
            className="bg-field"
            label={flagWords(lastFlag).label}
            value={overwriteState(row, lastFlag)}
            options={[
              {
                value: "inherit",
                label: t("gs.sameAsGroup"),
                sub: t("gs.sameIs", { answer: answer(lastFlag) }),
              },
              // I can only allow what I may do here myself.
              ...(mine.includes(lastFlag) || overwriteState(row, lastFlag) === "allow"
                ? [{ value: "allow" as const, label: t("gs.yesHere") }]
                : []),
              { value: "deny", label: t("gs.noHere") },
            ]}
            onPick={(state) => {
              setFlag(null)
              set(lastFlag, state)
            }}
          />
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
    </Page>
  )
}
