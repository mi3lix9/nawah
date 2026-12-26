// Who can see a Room, read from and written to its overwrites: "only some people" is `@everyone` denied ViewRoom, and
// ViewRoom allowed for each role or person who gets in. And where a Room lands when it moves one step.
import type { Overwrite, OverwriteTarget } from "@nawah/contracts"
import { withOverwriteState } from "./roles.ts"

/** What `overwrites.set` takes, but its scope. */
export interface OverwriteChange {
  readonly target: OverwriteTarget
  readonly allow: ReadonlyArray<string>
  readonly deny: ReadonlyArray<string>
}
type Rows = ReadonlyArray<Overwrite>
type Target = { readonly kind: "role" | "member"; readonly id: string }

const same = (a: Target, b: Target) => a.kind === b.kind && a.id === b.id
const rowOf = (rows: Rows, target: Target) => rows.find((r) => same(r.target, target))
const change = (rows: Rows, target: Target, state: "allow" | "deny" | "inherit"): OverwriteChange => ({
  target: target as OverwriteTarget,
  ...withOverwriteState(rowOf(rows, target), "ViewRoom", state),
})

export const roomAccess = (rows: Rows, everyoneId: string) => ({
  some: rowOf(rows, { kind: "role", id: everyoneId })?.deny.includes("ViewRoom") === true,
  who: rows.filter((r) => r.target.id !== everyoneId && r.allow.includes("ViewRoom")).map((r) => r.target),
})

/** Only some people: me first, so I never lock myself out. */
export const openToSome = (rows: Rows, everyoneId: string, me: string): ReadonlyArray<OverwriteChange> => [
  change(rows, { kind: "member", id: me }, "allow"),
  change(rows, { kind: "role", id: everyoneId }, "deny"),
]
/** Everyone again. Who was let in keeps their place, in case it closes once more. */
export const openToAll = (rows: Rows, everyoneId: string): ReadonlyArray<OverwriteChange> => [
  change(rows, { kind: "role", id: everyoneId }, "inherit"),
]
export const letIn = (rows: Rows, target: Target) => change(rows, target, "allow")
export const letOut = (rows: Rows, target: Target) => change(rows, target, "inherit")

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
