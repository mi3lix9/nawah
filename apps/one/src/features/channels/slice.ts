// One value of the store: a post on a moving list draws again only when what it shows has changed.
import type { Store } from "@nawah/client"
import { useSyncExternalStore } from "react"
import { useSession } from "../../session/provider.tsx"

/** `select` gives a primitive or something the store keeps, never a new object. */
export const useSlice = <A>(select: (store: Store) => A): A => {
  const session = useSession()
  return useSyncExternalStore(session.subscribe, () => select(session.getState().store))
}
