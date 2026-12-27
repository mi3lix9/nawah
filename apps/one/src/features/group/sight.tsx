// Asks before a change shows a Room to someone or hides it from them, wherever it is made: moving the Room, deleting its
// Section, or a permission. Who that is comes from the rows on the server now, not from what the screen had.
import {
  type AccessLayers,
  can,
  type GroupView,
  isCapped,
  knownName,
  memberOf,
  overwritesOf,
  type OverwriteChange,
  rolesOf,
  setRoles,
  type SightChange,
  sightChange,
  withAccessRow,
} from "@nawah/client"
import type { OverwriteScope, Room } from "@nawah/contracts"
import { type ReactNode, useState } from "react"
import { t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import type { Session } from "../../session/session.ts"
import { Confirm, useToast } from "../../ui/index.ts"
import { readOverwrites } from "./overwrites.ts"
import { roomScope, sectionScope } from "./settings/useOverwrites.ts"
import { sightWords } from "./sightWords.ts"

/** The change to be made. */
export type SightPlan =
  | { readonly _tag: "Move"; readonly room: Room; readonly sectionId: string | null }
  | { readonly _tag: "DeleteSection"; readonly sectionId: string }
  | {
      readonly _tag: "Row"
      readonly scope: OverwriteScope
      /** Made on the rows of that scope as they are, with those above it. */
      readonly make: (layers: AccessLayers) => OverwriteChange
    }

const roomsOf = (view: GroupView, plan: SightPlan): ReadonlyArray<Room> => {
  if (plan._tag === "Move") return [plan.room]
  const section = plan._tag === "DeleteSection" ? plan.sectionId : plan.scope.kind === "section" ? plan.scope.id : null
  return view.rooms
    .map((r) => r.room)
    .filter((r) => (section !== null ? r.sectionId === section : plan._tag === "Row" && r.id === plan.scope.id))
}

/** What the plan does to people, in words; null when nobody's sight of a Room changes. */
const effect = async (session: Session, view: GroupView, plan: SightPlan): Promise<string | null> => {
  const groupId = view.group.id
  const rooms = roomsOf(view, plan)
  // Someone who can't do everything may not see every Room of a Section.
  const hidden =
    !can(view.myPermissions, "Administrator") &&
    (plan._tag === "DeleteSection" || (plan._tag === "Row" && plan.scope.kind === "section"))
  if (rooms.length === 0 && !hidden) return null
  const sectionIds = new Set([
    ...rooms.map((r) => r.sectionId as string | null),
    plan._tag === "Move" ? plan.sectionId : null,
    plan._tag === "DeleteSection" ? plan.sectionId : null,
    plan._tag === "Row" && plan.scope.kind === "section" ? plan.scope.id : null,
  ])
  const scopes = [
    ...[...sectionIds].flatMap((id) => (id === null ? [] : [sectionScope(id)])),
    ...rooms.map((r) => roomScope(r.id)),
  ]
  await Promise.all(scopes.map((scope) => readOverwrites(session, scope)))
  if (!session.getState().store.roles[groupId]) {
    const roles = await session.call("roles.list", { groupId })
    session.update((s) => setRoles(s, groupId, roles))
  }
  const { store } = session.getState()
  const roles = rolesOf(store, groupId)
  const section = (id: string | null) => (id === null ? [] : overwritesOf(store, sectionScope(id)))
  const before = (r: Room): AccessLayers => [section(r.sectionId), overwritesOf(store, roomScope(r.id))]
  const after = (r: Room): AccessLayers => {
    const [above = [], own = []] = before(r)
    if (plan._tag === "Move") return [section(plan.sectionId), own]
    if (plan._tag === "DeleteSection") return [[], own]
    return plan.scope.kind === "section"
      ? [withAccessRow(above, plan.scope, plan.make([above])), own]
      : [above, withAccessRow(own, plan.scope, plan.make([above, own]))]
  }
  const rolesOfMember = (id: string) => memberOf(store, groupId, id)?.roleIds ?? []
  const me = { roleIds: view.me.roleIds, memberId: view.me.memberId as string }
  const owner = view.group.ownerId as string
  const people = (ids: ReadonlyArray<string>) => ids.filter((id) => id !== owner)
  const changeOf = (was: AccessLayers, is: AccessLayers): SightChange | null => {
    const c = sightChange(roles, was, is, rolesOfMember, me)
    return (
      c && {
        gains: { ...c.gains, members: people(c.gains.members) },
        loses: { ...c.loses, members: people(c.loses.members) },
        keep: { ...c.keep, members: people(c.keep.members) },
        me: me.memberId === owner ? null : c.me,
      }
    )
  }
  const changes = rooms.flatMap((r) => {
    const change = changeOf(before(r), after(r))
    return change ? [{ room: r.name, change }] : []
  })
  const unseen =
    hidden &&
    (() => {
      const rows = section(plan._tag === "DeleteSection" ? plan.sectionId : plan._tag === "Row" ? plan.scope.id : null)
      const is = plan._tag === "Row" ? withAccessRow(rows, plan.scope, plan.make([rows])) : []
      return changeOf([rows], [is]) !== null
    })()
  if (changes.length === 0 && !unseen) return null
  const names = await namesOf(
    session,
    view,
    changes.flatMap(({ change: c }) => [...c.gains.members, ...c.loses.members, ...c.keep.members]),
  )
  return [
    sightWords(changes, {
      role: (id) => roles.find((r) => r.id === id)?.name ?? "",
      member: (id) => (id === me.memberId ? t("gs.sight.you") : (names(id) ?? t("gs.someone"))),
    }),
    unseen ? t("gs.sight.hidden") : "",
  ]
    .filter(Boolean)
    .join(" ")
}

const namesOf = async (session: Session, view: GroupView, ids: ReadonlyArray<string>) => {
  const { store } = session.getState()
  const known = (id: string) => knownName(store, id)
  // The Group's own list has everyone in one answer, unless it is too large for one.
  const all =
    isCapped(view) || ids.every((id) => known(id) !== null)
      ? null
      : await session.call("groups.members", { groupId: view.group.id }).catch(() => null)
  return (id: string) =>
    known(id) ??
    all?.people.find((p) => p.person.id === id)?.person.displayName ??
    all?.bots.find((b) => b.bot.id === id)?.bot.displayName ??
    null
}

interface Ask {
  readonly title: string
  readonly action: string
  /** Asked anyway, with this first. */
  readonly always?: string
  readonly run: () => void
}

/** `ask` runs a change that hides and shows nothing at once, and any other after a yes. Draw `dialog` on the page. */
export const useSight = (view: GroupView): { ask: (plan: SightPlan, o: Ask) => void; dialog: ReactNode } => {
  const session = useSession()
  const toast = useToast()
  const [asked, setAsked] = useState<(Ask & { readonly text: string }) | null>(null)
  const [open, setOpen] = useState(false)
  const say = (o: Ask, text: string) => {
    setAsked({ ...o, text: [o.always, text].filter(Boolean).join(" ") })
    setOpen(true)
  }
  const ask = (plan: SightPlan, o: Ask) => {
    if (plan._tag !== "Row" && !can(view.myPermissions, "ManageRoles"))
      // The rows are only for those who manage roles: then it says that it can't tell.
      return say(o, t(plan._tag === "Move" ? "gs.sight.unknownMove" : "gs.sight.unknownDelete"))
    void effect(session, view, plan).then(
      (text) => (text !== null || o.always ? say(o, text ?? "") : o.run()),
      (e: Error) => toast(e.message),
    )
  }
  return {
    ask,
    dialog: (
      <Confirm
        open={open}
        onClose={() => setOpen(false)}
        title={asked?.title ?? ""}
        text={asked?.text ?? ""}
        action={asked?.action ?? ""}
        onConfirm={() => asked?.run()}
      />
    ),
  }
}
