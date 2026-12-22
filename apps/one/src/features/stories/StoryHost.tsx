// Mounted once beside the sheets: the story viewer and the composer, each open while `ui` says so. It also fetches
// the names of ring owners known only from Groups.
import { unknownStoryPeople } from "@nawah/client"
import { useEffect } from "react"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { loadGroupPeople } from "./data.ts"
import { StoryComposer } from "./StoryComposer.tsx"
import { StoryViewer } from "./StoryViewer.tsx"

export const StoryHost = () => {
  const session = useSession()
  const { store } = useSessionState()
  const unknown = unknownStoryPeople(store).join(",")
  useEffect(() => {
    if (unknown) loadGroupPeople(session, session.getState().store, unknown.split(","))
  }, [session, unknown])
  if (!store.server.rules.stories) return null
  return (
    <>
      <StoryViewer />
      <StoryComposer />
    </>
  )
}
