// Mounted once beside the sheets: the story viewer and the composer, each open while `ui` says so. It also fetches
// the names of ring owners known only from Groups.
import { unknownStoryPeople } from "@nawah/client"
import { useEffect, useState } from "react"
import { later } from "../../app/later.tsx"
import { useUi } from "../../app/ui.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { loadGroupPeople } from "./data.ts"

const StoryComposer = later(() => import("./StoryComposer.tsx").then((m) => m.StoryComposer))
const StoryViewer = later(() => import("./StoryViewer.tsx").then((m) => m.StoryViewer))
/** Asked for once, it stays: each leaves with a movement of its own. */
export const useOnce = (asked: boolean) => {
  const [some, setSome] = useState(asked)
  if (asked && !some) setSome(true)
  return some
}

export const StoryHost = () => {
  const session = useSession()
  const { store } = useSessionState()
  const viewing = useOnce(useUi((u) => u.storyViewer !== null))
  const composing = useOnce(useUi((u) => u.storyComposer !== null))
  const unknown = unknownStoryPeople(store).join(",")
  useEffect(() => {
    if (unknown) loadGroupPeople(session, session.getState().store, unknown.split(","))
  }, [session, unknown])
  if (!store.server.rules.stories) return null
  return (
    <>
      {viewing ? <StoryViewer /> : null}
      {composing ? <StoryComposer /> : null}
    </>
  )
}
