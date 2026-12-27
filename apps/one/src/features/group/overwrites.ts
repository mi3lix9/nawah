// The rows of a Room or a Section: read again when the Group changes, and changed one after another.
import { overwriteKey, overwritesOf, setOverwrites, withAccessRow, type OverwriteChange } from "@nawah/client"
import type { Overwrite, OverwriteScope } from "@nawah/contracts"
import type { Session } from "../../session/session.ts"
import { editsBy } from "./edits.ts"

type Rows = ReadonlyArray<Overwrite>
const scopeOf = (key: string) => {
  const at = key.indexOf(":")
  return { kind: key.slice(0, at), id: key.slice(at + 1) } as OverwriteScope
}
const says = (rows: Rows, target: Overwrite["target"]) => {
  const row = rows.find((r) => r.target.kind === target.kind && r.target.id === target.id)
  return JSON.stringify([[...(row?.allow ?? [])].sort(), [...(row?.deny ?? [])].sort()])
}

const edits = editsBy<Session, Rows>((session, key) => {
  const scope = scopeOf(key)
  return {
    get: () => overwritesOf(session.getState().store, scope),
    show: (rows) => session.update((s) => setOverwrites(s, scope, rows)),
    send: async (next, was) => {
      let rows = was
      for (const target of [...next, ...was].map((r) => r.target)) {
        if (says(next, target) === says(rows, target)) continue
        const row = next.find((r) => r.target.kind === target.kind && r.target.id === target.id)
        rows = await session.call("overwrites.set", {
          scope,
          target,
          allow: row?.allow ?? [],
          deny: row?.deny ?? [],
        } as never)
      }
      return rows
    },
    read: () => session.call("overwrites.get", { scope }),
  }
})

export const readOverwrites = (session: Session, scope: OverwriteScope) =>
  edits(session, overwriteKey(scope))
    .refresh()
    .then(() => overwritesOf(session.getState().store, scope))

/** `make` gets the rows as they are when its turn comes. */
export const changeOverwrites = (session: Session, scope: OverwriteScope, make: (rows: Rows) => OverwriteChange) =>
  edits(session, overwriteKey(scope)).change((rows) => withAccessRow(rows, scope, make(rows)))
