import { type AccessLayers, type GroupView, overwriteKey, overwritesOf } from "@nawah/client"
import type { OverwriteScope, Room } from "@nawah/contracts"
import { useEffect, useRef } from "react"
import { useSession, useSessionState } from "../../../session/provider.tsx"
import { useLoad } from "../../agents/data.ts"
import { readOverwrites } from "../overwrites.ts"

/** What is different in a Room or a Section; `ready` once it was asked. Someone else's change of the Group reads it again. */
export const useOverwrites = (view: GroupView, scope: OverwriteScope | null) => {
  const session = useSession()
  const { store } = useSessionState()
  const load = useLoad(scope ? overwriteKey(scope) : null, (s) => readOverwrites(s, scope!))
  const seen = useRef(view)
  useEffect(() => {
    if (seen.current === view) return
    seen.current = view
    if (scope) readOverwrites(session, scope).catch(() => {})
    // Only the Group's change; another scope is read by the load above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, view])
  const ready = scope !== null && store.overwrites[overwriteKey(scope)] !== undefined
  return { rows: scope ? overwritesOf(store, scope) : [], ready, failed: load.error !== null, retry: load.retry }
}

export const roomScope = (id: string) => ({ kind: "room", id }) as OverwriteScope
export const sectionScope = (id: string) => ({ kind: "section", id }) as OverwriteScope

/** What decides about a Room: the rows of its Section, then its own. `room` null: nothing is asked. */
export const useLayers = (view: GroupView, room: Pick<Room, "id" | "sectionId"> | null) => {
  const section = useOverwrites(view, room?.sectionId ? sectionScope(room.sectionId) : null)
  const own = useOverwrites(view, room ? roomScope(room.id) : null)
  const layers: AccessLayers = [section.rows, own.rows]
  return {
    layers,
    own: own.rows,
    ready: own.ready && (!room?.sectionId || section.ready),
    failed: own.failed || section.failed,
    retry: () => {
      own.retry()
      if (room?.sectionId) section.retry()
    },
  }
}
