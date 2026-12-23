// Native: rows scroll into view through the list itself (Scroller.tsx), by their key. Web: reveal.web.ts.
import type { VirtualListHandle } from "one/ui"
import type { Row } from "./MessageList.tsx"

export interface MountedList {
  readonly rows: () => ReadonlyArray<Row>
  readonly handle: () => VirtualListHandle | null
}
/** The lists on screen, the last opened at the end: a Thread's lies over its chat's. */
const lists: Array<MountedList> = []

export const mountList = (list: MountedList) => {
  lists.push(list)
  return () => void lists.splice(lists.indexOf(list), 1)
}

/** Waits up to 3 s for a row that `is`, then scrolls to it. */
const reveal = async (
  is: (row: Row) => boolean,
  to: { viewPosition?: number; viewOffset?: number; animated: boolean },
) => {
  for (let i = 0; i < 30; i++) {
    for (const list of [...lists].reverse()) {
      const index = list.rows().findIndex(is)
      const handle = list.handle()
      if (index >= 0 && handle) return handle.scrollToIndex({ index, ...to })
    }
    await new Promise<void>((r) => setTimeout(() => r(), 100))
  }
}

const middle = { viewPosition: 0.5, animated: true }

/** Brings a message to the middle of its list. */
export const revealMessage = (messageId: string, _pane: "main" | "thread") => reveal((r) => r.key === messageId, middle)

/** Brings the "N new messages" divider to the top of the list, clear of the top bar, which floats over it. */
export const scrollToUnread = () => void reveal((r) => r.unread === true, { viewOffset: 88, animated: false })

/** A private question goes under the last message, so the list's end shows it, and the list stays there as the answer
 *  comes. An approval card's id is a web thing. */
export const scrollToId = (id: string) => {
  // Once its row is drawn.
  if (!id.startsWith("approval-")) setTimeout(() => lists.at(-1)?.handle()?.scrollToEnd({ animated: true }), 150)
}
