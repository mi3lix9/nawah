import { overwriteKey, overwritesOf, setOverwrites } from "@nawah/client"
import type { OverwriteScope } from "@nawah/contracts"
import { useSessionState } from "../../../session/provider.tsx"
import { useLoad } from "../../agents/data.ts"

/** What is different in a Room or a Section; `ready` once it was asked. */
export const useOverwrites = (scope: OverwriteScope | null) => {
  const { store } = useSessionState()
  const load = useLoad(scope ? overwriteKey(scope) : null, (session) =>
    session
      .call("overwrites.get", { scope: scope! })
      .then((list) => session.update((s) => setOverwrites(s, scope!, list))),
  )
  const ready = scope !== null && store.overwrites[overwriteKey(scope)] !== undefined
  return { rows: scope ? overwritesOf(store, scope) : [], ready, failed: load.error !== null, retry: load.retry }
}
