// The sheets of Groups that open from anywhere: inviting, a new Room, a new Group, a forum's new Post and its tags.
// Each draws its own top and its main button. The last one stays drawn while it closes.
import { type ReactNode, useRef } from "react"
import { openSheet, type Sheet as SheetT, useUi } from "../../app/ui.ts"
import { useSessionState } from "../../session/provider.tsx"
import { NewPostSheet, PostTagsSheet } from "../forum/sheets.tsx"
import { AddRoomSheet } from "./AddRoomSheet.tsx"
import { InviteSheet } from "./InviteSheet.tsx"
import { NewGroupSheet } from "./NewGroupSheet.tsx"

const TAGS = ["AddMembers", "AddRoom", "NewGroup", "NewPost", "PostTags"] as const
type Mine = Extract<SheetT, { _tag: (typeof TAGS)[number] }>
export const isGroupSheet = (s: SheetT | null): s is Mine =>
  s !== null && (TAGS as ReadonlyArray<string>).includes(s._tag)

const close = () => openSheet(null)

export const GroupSheets = () => {
  const s = useUi((u) => u.sheet)
  const { store } = useSessionState()
  /** `n`: each opening starts anew, with nothing typed. */
  const last = useRef<{ s: Mine; n: number } | null>(null)
  if (isGroupSheet(s) && last.current?.s !== s) last.current = { s, n: (last.current?.n ?? 0) + 1 }
  if (last.current === null) return null
  const { s: mine, n } = last.current
  const open = s === mine
  const view = "groupId" in mine ? store.groups[mine.groupId] : undefined
  let node: ReactNode = null
  switch (mine._tag) {
    case "AddMembers":
      node = view ? <InviteSheet key={n} view={view} open={open} first={mine.first ?? null} onClose={close} /> : null
      break
    case "AddRoom":
      node = view ? <AddRoomSheet key={n} view={view} open={open} onClose={close} /> : null
      break
    case "NewGroup":
      node = <NewGroupSheet key={n} open={open} onClose={close} />
      break
    case "NewPost":
      node = <NewPostSheet key={n} conversationId={mine.conversationId} open={open} onClose={close} />
      break
    case "PostTags":
      node = <PostTagsSheet key={n} rootId={mine.rootId} open={open} onClose={close} />
      break
  }
  return node
}
