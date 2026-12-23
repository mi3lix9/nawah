// What an automation's run left in a chat, for views on any platform: the post under its system line, and whether it
// still waits for its owner.
import type { Approval, AutomationRun, Message } from "@nawah/contracts"
import { sameId } from "./live.ts"
import { approvalClosed, pendingApprovalsFor } from "./select.ts"
import type { Store } from "./store.ts"

/** What the run posted, from its Thread's replies: the Bot's first one. Later ones are the talk about it. */
export const runPost = (store: Store, root: Message): Message | null =>
  (store.threads[root.id] ?? []).find(
    (m) =>
      (m.kind === "bot-reply" || m.kind === "bot-html") && sameId(m.authorId, root.authorId) && m.deletedAt === null,
  ) ?? null

/** The open approval card in the run's Thread: its owner answers it, everyone else sees that the Bot waits. */
export const runWaits = (store: Store, root: Message): Message | null =>
  (store.threads[root.id] ?? []).find((m) => m.kind === "approval" && !approvalClosed(store, m)) ?? null

/** The Thread has replies I haven't loaded: a run's post is read in the room, without opening it. */
export const runUnloaded = (store: Store, root: Message): boolean =>
  root.lastReplyAt !== null && !(store.threads[root.id] ?? []).some((m) => m.createdAt >= root.lastReplyAt!)

/** My Bot's open Approvals that none of these turns shows: a turn I asked for myself is in no list of activity. */
export const otherApprovals = (
  store: Store,
  botId: string,
  shown: ReadonlyArray<AutomationRun["turnId"]>,
): ReadonlyArray<Approval> => pendingApprovalsFor(store, botId).filter((a) => !shown.includes(a.turnId))

/** The Approval a run or a person's turn waits for; also a run that ended by asking whether to post. */
export const approvalOfTurn = (store: Store, botId: string, turnId: AutomationRun["turnId"]): Approval | null =>
  turnId === null ? null : (pendingApprovalsFor(store, botId).find((a) => a.turnId === turnId) ?? null)
