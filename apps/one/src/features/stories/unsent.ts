// Posting a Story, and one that didn't go through: it stays here until it is posted or thrown away.
import { uploadMetaOf, upsertStory } from "@nawah/client"
import type { StoryAudience, StoryHours } from "@nawah/contracts"
import { useSyncExternalStore } from "react"
import { onForgetAccount } from "../../session/account.ts"
import { settled } from "../../session/inOrder.ts"
import type { Session } from "../../session/session.ts"
import { type Picked, typedBlob } from "../conversation/attach/picked.ts"
import { CLOSE_FRIENDS } from "./closeFriends.ts"

type Poster = Pick<Session, "call" | "upload" | "update">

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

export interface Unsent extends NewStory {
  readonly id: number
  /** On its way again. */
  readonly sending: boolean
}

let unsent: ReadonlyArray<Unsent> = []
let id = 0
/** Goes up when the account changes: what was on its way belongs to the one before. */
let turn = 0
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))
const setUnsent = (next: ReadonlyArray<Unsent>) => {
  unsent = next
  listeners.forEach((l) => l())
}
/** Every Story of mine that didn't go through, oldest first. */
export const unsentNow = () => unsent
export const useUnsent = () => useSyncExternalStore(subscribe, unsentNow, unsentNow)
export const discard = (which: number) => setUnsent(unsent.filter((x) => x.id !== which))
onForgetAccount(() => {
  turn++
  setUnsent([])
})

const send = async (session: Poster, s: NewStory) => {
  // Somebody I just took out of my Close friends must not see it.
  if (s.audience?._tag === "closeFriends") await settled(CLOSE_FRIENDS)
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
  session.update((store) => upsertStory(store, story))
}

/** When it fails it waits here; not when its words break the server's rules: the composer still has them, to change. */
export const postStory = async (session: Poster, s: NewStory) => {
  const mine = turn
  try {
    await send(session, s)
  } catch (e) {
    if (mine === turn && (e as { _tag?: string })._tag !== "AgainstRules")
      setUnsent([...unsent, { ...s, id: ++id, sending: false }])
    throw e
  }
}

/** Once at a time, whatever is pressed: false when it is on its way already. */
export const retryStory = async (session: Poster, which: number): Promise<boolean> => {
  const s = unsent.find((x) => x.id === which)
  if (!s || s.sending) return false
  const sending = (on: boolean) => setUnsent(unsent.map((x) => (x.id === which ? { ...x, sending: on } : x)))
  sending(true)
  try {
    await send(session, s)
  } catch (e) {
    sending(false)
    throw e
  }
  discard(which)
  return true
}
