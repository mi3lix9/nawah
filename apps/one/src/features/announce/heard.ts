// What a screen reader is told of the open chat. Pure: from a live message and what was known before it came.
import {
  approvalDecider,
  approvalWords,
  botOwnerId,
  directory,
  isMainFlow,
  messageLine,
  sameId,
  type Store,
  turnEnd,
  whoOf,
} from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { iso, t } from "../../i18n.ts"

/** An open conversation (`rootId` null) or Thread. */
export interface Place {
  readonly conversationId: string
  readonly rootId: string | null
}
/** `message`: several at once are only counted. `alone`: a Bot's answer or its Approval, always said whole. */
export type Kind = "message" | "alone"

const known = (store: Store, m: Message) =>
  [...(store.messages[m.conversationId] ?? []), ...(store.threads[m.threadRootId ?? m.id] ?? [])].find(
    (x) => x.id === m.id,
  )

/** Whether `m` is news here; null: nothing to say. `before`: the store as it was. */
export const heard = (before: Store, m: Message, { conversationId, rootId }: Place): Kind | null => {
  if (m.conversationId !== conversationId) return null
  if (rootId === null ? !isMainFlow(m) : m.threadRootId !== rootId && m.id !== rootId) return null
  if (m.deletedAt !== null || m.hidden || m.kind === "system" || m.kind === "bot-step") return null
  if (sameId(m.authorId, before.me?.person.id)) return null
  const was = known(before, m)
  if (m.kind === "bot-reply") return !m.streaming && (!was || was.streaming) ? "alone" : null
  if (was) return null
  return m.kind === "approval" ? "alone" : "message"
}

const MOST = 240
/** One line, without the picture that stands before "3 photos", and not a whole page of it. */
const brief = (text: string) => {
  const line = text
    .replace(/^\p{Extended_Pictographic}\uFE0F?\s+(?=\S)/u, "")
    .replace(/\s+/g, " ")
    .trim()
  return line.length <= MOST
    ? line
    : `${line.slice(0, line.lastIndexOf(" ", MOST) > 0 ? line.lastIndexOf(" ", MOST) : MOST)}…`
}

const ENDS = {
  stopped: "turn.stopped",
  failed: "turn.failed",
  "not-started": "turn.notStarted",
  offline: "turn.offline",
  restarted: "turn.restarted",
  deleted: "turn.deleted",
  limit: "turn.limit",
} as const

/** The sentence for one of them. */
export const sayWords = (store: Store, m: Message): string => {
  const dir = directory(store)
  const name = iso(whoOf(dir, m.authorId).name)
  if (m.kind === "approval") {
    const a = m.ref ? store.approvals[m.ref] : undefined
    const owner = approvalDecider(store, m, botOwnerId(store, m.authorId))
    // Only its owner can read what a Bot asks.
    if (!a) return t("say.waitsFor", { bot: name, owner: owner ? iso(whoOf(dir, owner).name) : t("approval.theOwner") })
    const asks = a.questions?.[0]
    return t(asks ? "say.asks" : "say.needsOk", { bot: name, what: brief(asks ? asks.question : approvalWords(a)) })
  }
  const end = turnEnd(m)
  const words =
    end.how === "done" ? brief(messageLine(m)) : [t(ENDS[end.how]), brief(end.said)].filter(Boolean).join(". ")
  return t("say.message", { name, words })
}
