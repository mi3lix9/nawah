// Posting a Story, and one that didn't go through: it stays here until it is posted or thrown away.
import { uploadMetaOf } from "@nawah/client"
import type { StoryAudience, StoryHours } from "@nawah/contracts"
import { useSyncExternalStore } from "react"
import { onForgetAccount } from "../../session/account.ts"
import type { Session } from "../../session/session.ts"
import { type Picked, typedBlob } from "../conversation/attach/picked.ts"
import { storyActions } from "./data.ts"

export type Draft =
  | { readonly _tag: "text"; readonly text: string; readonly background: number }
  | { readonly _tag: "media"; readonly file: Picked }

export interface NewStory {
  readonly draft: Draft
  readonly caption: string
  readonly groupId: string | null
  /** null for a Group's: every member sees it. */
  readonly audience: StoryAudience | null
  readonly hours: StoryHours
  readonly keep: boolean
  readonly saving: boolean
}

let unsent: NewStory | null = null
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))
export const setUnsent = (next: NewStory | null) => {
  unsent = next
  listeners.forEach((l) => l())
}
export const useUnsent = () => useSyncExternalStore(subscribe, () => unsent)
onForgetAccount(() => setUnsent(null))

export const postStory = async (session: Session, s: NewStory) => {
  try {
    const content =
      s.draft._tag === "text"
        ? { _tag: "text" as const, text: s.draft.text.trim(), background: s.draft.background }
        : {
            _tag: "media" as const,
            mediaId: (
              await session.upload(
                typedBlob(await (await fetch(s.draft.file.uri)).blob(), s.draft.file.type),
                uploadMetaOf(s.draft.file),
              )
            ).id,
          }
    const story = await session.call("stories.post", {
      content,
      caption: s.caption.trim(),
      audience: s.audience,
      groupId: s.groupId as never,
      hours: s.hours,
      keepOnProfile: s.keep,
      allowSaving: s.saving,
    })
    storyActions(session).posted(story)
    setUnsent(null)
  } catch (e) {
    setUnsent(s)
    throw e
  }
}
