// What a session does with Bot summaries beside its main stream: loads the Now lines and my choices, keeps them current,
// and reloads what a reconnect may have missed. All of it is quiet: a failure here never reaches the rest.
import type { LiveEvent } from "@nawah/contracts"
import type { SessionCall, SummarySignal } from "./NawahClient.ts"
import { PRELOAD_CONCURRENCY } from "./receipts.ts"
import type { Store } from "./store.ts"
import {
  applySummary,
  linesToCheck,
  onlyPrivateOf,
  summariesOn,
  withGroupSettings,
  withMySummaries,
  withNowLines,
  withPrivateMessages,
} from "./summaries.ts"

/** Runs `f` over `ids`, a few at a time; one that fails is left out quietly. */
export const eachFew = (ids: ReadonlyArray<string>, f: (id: string) => Promise<unknown>): Promise<void> => {
  const left = [...ids]
  const worker = async () => {
    for (let id = left.shift(); id !== undefined; id = left.shift()) await f(id).catch(() => {})
  }
  return Promise.all(Array.from({ length: PRELOAD_CONCURRENCY }, worker)).then(() => {})
}

export interface SummaryFollowerDeps {
  readonly call: SessionCall
  readonly read: () => Store
  readonly update: (f: (store: Store) => Store) => void
  /** A conversation and its newest page into the store; marks nothing read. */
  readonly preload: (conversationId: string) => Promise<unknown>
  readonly openConversation: () => string | null
}

export const makeSummaryFollower = ({ call, read, update, preload, openConversation }: SummaryFollowerDeps) => {
  /** Rooms loaded since the last connect: only those can tell whether their line is current. */
  const checked = new Set<string>()
  /** Groups whose `mine` was asked for since then. */
  const asked = new Set<string>()

  const once = (seen: Set<string>, f: (id: string) => Promise<unknown>) => (id: string) => {
    seen.add(id)
    return f(id).catch(() => void seen.delete(id))
  }

  const checkLines = () => {
    if (read().me === null) return
    const ids = linesToCheck(read()).filter((id) => !checked.has(id))
    ids.forEach((id) => checked.add(id))
    void eachFew(ids, once(checked, preload))
  }

  const loadLines = () =>
    call("summaries.nowLines", {}).then(
      (lines) => {
        update((s) => withNowLines(s, lines))
        checkLines()
      },
      () => {},
    )

  /** My choices in each Group: the chat's menu offers them only where a Bot reads. */
  const loadMine = () => {
    const ids = read().home.flatMap((r) => (r.type === "group" && !asked.has(r.group.id) ? [r.group.id as string] : []))
    ids.forEach((id) => asked.add(id))
    void eachFew(
      ids,
      once(asked, (id) =>
        call("summaries.mine", { groupId: id as never }).then((mine) => update((s) => withMySummaries(s, id, mine))),
      ),
    )
    return ids.length > 0
  }

  /** The stream (re)started: what I missed. Private messages elsewhere load again when their conversation opens. */
  const reload = () => {
    void loadLines()
    loadMine()
    const open = openConversation()
    update((s) => onlyPrivateOf(s, open))
    if (open !== null && read().summaries.privateMessages[open])
      call("privateMessages.list", { conversationId: open as never }).then(
        (list) => update((s) => withPrivateMessages(s, open, list)),
        () => {},
      )
  }

  return {
    /** The socket opened (again): whatever is cached may be behind. */
    connected: () => {
      checked.clear()
      asked.clear()
    },
    /** The chat list is loaded, and `preloading` are on their way. */
    bootstrapped: (preloading: ReadonlyArray<string>) => {
      preloading.forEach((id) => checked.add(id))
      if (!summariesOn(read())) return
      checkLines()
      loadMine()
    },
    /** A main event, already in the store: a Group I just got into has choices and maybe a line. */
    onLive: (event: LiveEvent) => {
      if (!summariesOn(read())) return
      if (event._tag === "HomeRowRemoved" && event.groupId !== null) asked.delete(event.groupId)
      if (event._tag === "HomeRowUpserted" && event.row.type === "group" && loadMine()) void loadLines()
    },
    onSummary: (signal: SummarySignal) => {
      if (signal._tag === "Subscribed") return reload()
      const { event } = signal
      update((s) => applySummary(s, event))
      if (event._tag === "NowLineChanged") checkLines()
      if (event._tag !== "Changed" || event.what !== "group-settings") return
      // It doesn't say which Group.
      asked.clear()
      loadMine()
      void eachFew(Object.keys(read().summaries.groupSettings), (botId) =>
        call("summaries.groupSettings", { botId: botId as never }).then((list) =>
          update((s) => withGroupSettings(s, botId, list)),
        ),
      )
    },
  }
}
