// Going to a message: every list on screen is known here, and scrolls itself (a list keeps only the rows near the screen,
// so there may be no element to scroll to).
import type { VirtualListHandle } from "one/ui"
import { useSyncExternalStore } from "react"
import { reducedMotion } from "../../motion/index.ts"
import type { Row } from "./MessageList.tsx"

export type Where = "main" | "thread"

export interface MountedList {
  readonly pane: Where
  readonly rows: () => ReadonlyArray<Row>
  readonly handle: () => VirtualListHandle | null
  /** How much of the list's top the bar covers. */
  readonly top: () => number
}
/** The lists on screen, the last opened at the end: a Thread's lies over its chat's. */
const lists: Array<MountedList> = []

export const mountList = (list: MountedList) => {
  lists.push(list)
  return () => void lists.splice(lists.indexOf(list), 1)
}

// ---- the message somebody was just taken to ------------------------------------------------------------------------

let flashed: string | null = null
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))
const flash = (id: string | null) => {
  flashed = id
  listeners.forEach((l) => l())
}
/** Long enough to find it with the eyes. */
const FLASH = 1600

/** Whether this message is the one I was just taken to. */
export const useFlashed = (messageId: string) => useSyncExternalStore(subscribe, () => flashed === messageId)

// ---- going there ---------------------------------------------------------------------------------------------------

const wait = (ms: number) => new Promise<void>((done) => setTimeout(() => done(), ms))

/** Waits up to 3 s for a row that `is` in a list, then scrolls to it; false: a list is there without it. */
const reveal = async (is: (row: Row) => boolean, pane: Where | null, to: "middle" | "top") => {
  for (let i = 0; i < 30; i++) {
    for (const list of [...lists].reverse()) {
      if (pane !== null && list.pane !== pane) continue
      const index = list.rows().findIndex(is)
      const handle = list.handle()
      if (index < 0 || !handle) continue
      if (to === "top") handle.scrollToIndex({ index, viewOffset: list.top(), animated: false })
      else handle.scrollToIndex({ index, viewPosition: 0.5, animated: !reducedMotion() })
      return true
    }
    await wait(100)
  }
  return lists.some((list) => pane === null || list.pane === pane) ? false : null
}

/** Brings a message to the middle of its list, and marks it for a moment. False: it isn't in the list. */
export const revealMessage = async (messageId: string, pane: Where) => {
  const found = await reveal((r) => r.id === messageId, pane, "middle")
  if (!found) return found
  clearTimeout(timer)
  flash(messageId)
  timer = setTimeout(() => flash(null), FLASH)
  return true
}

/** A Thread's first message stands over its list, not in it. */
export const revealFirst = () =>
  lists
    .findLast((l) => l.pane === "thread")
    ?.handle()
    ?.scrollTo({ y: 0, animated: !reducedMotion() })

/** Brings the "N new messages" line under the top bar. */
export const scrollToUnread = () => void reveal((r) => r.unread === true, "main", "top")

/** An Approval by its card's id (`approval-<id>`) goes to the middle; a private question is under the last message, so
 *  the list goes to its end and stays there as the answer comes. */
export const scrollToId = (id: string) => {
  if (id.startsWith("approval-")) return void reveal((r) => r.ref === id.slice("approval-".length), null, "middle")
  // Once its row is drawn.
  setTimeout(() => lists.at(-1)?.handle()?.scrollToEnd({ animated: !reducedMotion() }), 150)
}
