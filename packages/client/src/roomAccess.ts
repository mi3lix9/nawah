// Who can see a Room and what they may do there, from the rows of its Section and then its own; what a change of them
// does to people; and where a Room lands when it moves one step.
import type { Overwrite, OverwriteScope, OverwriteTarget, Permission, Role } from "@nawah/contracts"
import { withOverwriteState } from "./roles.ts"

/** What `overwrites.set` takes, but its scope. */
export interface OverwriteChange {
  readonly target: OverwriteTarget
  readonly allow: ReadonlyArray<string>
  readonly deny: ReadonlyArray<string>
}
type Rows = ReadonlyArray<Overwrite>
export interface AccessTarget {
  readonly kind: "role" | "member"
  readonly id: string
}
/** The rows of the Room's Section, then the Room's own, as the server applies them; one empty list when there is none. */
export type AccessLayers = ReadonlyArray<Rows>
/** Whose answer is asked: the roles they hold beside everyone's, and their own id, whose rows count for them alone. */
export interface AccessOf {
  readonly roleIds: ReadonlyArray<string>
  readonly memberId?: string
}
type Roles = ReadonlyArray<Pick<Role, "id" | "everyone" | "permissions">>

const same = (a: AccessTarget, b: AccessTarget) => a.kind === b.kind && a.id === b.id
export const accessRow = (rows: Rows, target: AccessTarget) => rows.find((r) => same(r.target, target))
/** The list after one row was written: a row with nothing in it is no row. */
export const withAccessRow = (rows: Rows, scope: OverwriteScope, change: OverwriteChange): Rows => [
  ...rows.filter((r) => !same(r.target, change.target)),
  ...(change.allow.length + change.deny.length > 0 ? [{ scope, ...change } as Overwrite] : []),
]

/**
 * Whether they may do this, as the server works it out: the Group's roles, then in each layer the row of everyone, the
 * rows of their roles together (a yes wins over a no), and their own. Whether they see the Room at all is another question.
 */
export const mayWith = (roles: Roles, layers: AccessLayers, who: AccessOf, flag: Permission): boolean => {
  const held = roles.filter((r) => r.everyone || who.roleIds.includes(r.id))
  if (held.some((r) => r.permissions.includes("Administrator"))) return true
  let may = held.some((r) => r.permissions.includes(flag))
  const everyone = roles.find((r) => r.everyone)?.id
  const apply = (rows: Rows) => {
    if (rows.some((r) => r.allow.includes(flag))) may = true
    else if (rows.some((r) => r.deny.includes(flag))) may = false
  }
  for (const rows of layers) {
    apply(rows.filter((r) => r.target.kind === "role" && r.target.id === everyone))
    apply(rows.filter((r) => r.target.kind === "role" && r.target.id !== everyone && who.roleIds.includes(r.target.id)))
    apply(rows.filter((r) => r.target.kind === "member" && r.target.id === who.memberId))
  }
  return may
}

/** Who sees a Room, as its settings say it. Those who can do everything always do and are in no list. */
export interface RoomSight {
  /** Someone without any role does. */
  readonly all: boolean
  /** Of those whose own answer isn't everyone's: who sees it when not everyone does, or who doesn't when everyone does. */
  readonly roles: ReadonlyArray<string>
  readonly members: ReadonlyArray<string>
}
type RolesOf = (memberId: string) => ReadonlyArray<string>
const targetsOf = (layers: AccessLayers, kind: "role" | "member") => [
  ...new Set(layers.flat().flatMap((r) => (r.target.kind === kind ? [r.target.id as string] : []))),
]

export const roomSight = (roles: Roles, layers: AccessLayers, rolesOf: RolesOf): RoomSight => {
  const sees = (who: AccessOf) => mayWith(roles, layers, who, "ViewRoom")
  const all = sees({ roleIds: [] })
  return {
    all,
    roles: roles
      .filter((r) => !r.everyone && !r.permissions.includes("Administrator") && sees({ roleIds: [r.id] }) !== all)
      .map((r) => r.id),
    // Someone whose roles say the same is told by their roles.
    members: targetsOf(layers, "member").filter((id) => {
      const mine = sees({ roleIds: rolesOf(id), memberId: id })
      return mine !== all && mine !== sees({ roleIds: rolesOf(id) })
    }),
  }
}

/** The row that makes this target see the last layer's Room, or not: nothing of its own when that is the answer already. */
export const withSight = (
  roles: Roles,
  layers: AccessLayers,
  everyoneId: string,
  target: AccessTarget,
  see: boolean,
): OverwriteChange => {
  const rows = layers.at(-1) ?? []
  const row = accessRow(rows, target)
  const bare = { target: target as OverwriteTarget, ...withOverwriteState(row, "ViewRoom", "inherit") }
  const after = [...layers.slice(0, -1), withAccessRow(rows, {} as OverwriteScope, bare)]
  const who: AccessOf =
    target.kind === "member"
      ? { roleIds: [], memberId: target.id }
      : { roleIds: target.id === everyoneId ? [] : [target.id] }
  if (mayWith(roles, after, who, "ViewRoom") === see) return bare
  return { target: bare.target, ...withOverwriteState(row, "ViewRoom", see ? "allow" : "deny") }
}

/** Who gains or loses sight of a Room. `all`: everyone but those in `keep`, who see it as before. */
export interface SightChange {
  readonly gains: {
    readonly all: boolean
    readonly roles: ReadonlyArray<string>
    readonly members: ReadonlyArray<string>
  }
  readonly loses: {
    readonly all: boolean
    readonly roles: ReadonlyArray<string>
    readonly members: ReadonlyArray<string>
  }
  readonly keep: { readonly roles: ReadonlyArray<string>; readonly members: ReadonlyArray<string> }
  /** Me among them. */
  readonly me: "gains" | "loses" | null
}

/** null: nobody's answer changes. */
export const sightChange = (
  roles: Roles,
  before: AccessLayers,
  after: AccessLayers,
  rolesOf: RolesOf,
  me: AccessOf,
): SightChange | null => {
  const turn = (who: AccessOf) => {
    const was = mayWith(roles, before, who, "ViewRoom")
    const is = mayWith(roles, after, who, "ViewRoom")
    return was === is ? null : is ? "gains" : "loses"
  }
  const all = turn({ roleIds: [] })
  const each = roles.filter((r) => !r.everyone).map((r) => ({ id: r.id as string, turn: turn({ roleIds: [r.id] }) }))
  const people = targetsOf([...before, ...after], "member").flatMap((id) => {
    const own = turn({ roleIds: rolesOf(id), memberId: id })
    // Said already with everyone, or with a role of theirs.
    return own !== null && (own === all || own === turn({ roleIds: rolesOf(id) })) ? [] : [{ id, turn: own }]
  })
  const by = (way: "gains" | "loses") => ({
    all: all === way,
    roles: each.flatMap((x) => (x.turn === way && all !== way ? [x.id] : [])),
    members: people.flatMap((x) => (x.turn === way ? [x.id] : [])),
  })
  const left = roomSight(roles, after, rolesOf)
  const change: SightChange = {
    gains: by("gains"),
    loses: by("loses"),
    keep: all === null ? { roles: [], members: [] } : { roles: left.roles, members: left.members },
    me: turn(me),
  }
  const none = [change.gains, change.loses].every((x) => !x.all && x.roles.length + x.members.length === 0)
  return none && change.me === null ? null : change
}

/** How many permissions are different here; who sees the Room is told on its own. */
export const roomChanges = (rows: Rows): number =>
  rows.reduce((n, r) => n + [...r.allow, ...r.deny].filter((p) => p !== "ViewRoom").length, 0)

interface Placed {
  readonly id: string
  readonly sectionId: string | null
  readonly position: number
}

/** One step up or down: between the next two Rooms, or at a Section's edge into the one beside it. null: it's at the end. */
export const roomStep = (
  rooms: ReadonlyArray<Placed>,
  /** In order; the Rooms without one come before them all. */
  sections: ReadonlyArray<string>,
  id: string,
  by: -1 | 1,
): { readonly sectionId: string | null; readonly position: number } | null => {
  const room = rooms.find((r) => r.id === id)
  if (!room) return null
  const inside = (sectionId: string | null) =>
    rooms.filter((r) => r.sectionId === sectionId).sort((a, b) => a.position - b.position)
  const here = inside(room.sectionId)
  const i = here.findIndex((r) => r.id === id)
  const next = here[i + by]
  if (next) {
    const past = here[i + 2 * by]
    return { sectionId: room.sectionId, position: past ? (next.position + past.position) / 2 : next.position + by }
  }
  const order = [null, ...sections]
  const to = order[order.indexOf(room.sectionId) + by]
  if (to === undefined) return null
  const there = inside(to)
  const edge = by === 1 ? there[0] : there.at(-1)
  return { sectionId: to, position: edge ? edge.position - by : 0 }
}
