// A Bot's turn as its reader sees it: how it ended, what my message waits for, and its text in pieces that don't change
// while more arrives. The server tells an end only by its last line ("Failed: …"), in English (serverWords.ts).
import type { Message } from "@nawah/contracts"
import { sameId } from "./live.ts"
import type { Store } from "./store.ts"

export type TurnEnding =
  | "done"
  | "stopped"
  /** Its computer went away in the middle. */
  | "offline"
  | "restarted"
  | "deleted"
  /** Its AI plan has nothing left for now. */
  | "limit"
  | "not-started"
  | "failed"

export interface TurnEnd {
  readonly how: TurnEnding
  /** What the Bot itself wrote, without the server's line. */
  readonly said: string
  /** The reason as the computer gave it; null when there is none worth showing. */
  readonly why: string | null
}

const LINES: Readonly<Record<string, TurnEnding>> = {
  "Stopped.": "stopped",
  "Interrupted: your computer went offline.": "offline",
  "Interrupted: the server restarted.": "restarted",
  "Stopped: the Bot was deleted.": "deleted",
  "Failed: something went wrong.": "failed",
}
const LIMIT = /usage limit|rate.?limit|hit your limit|limit reached|quota|too many requests/i

export const turnEnd = (m: Pick<Message, "kind" | "body" | "streaming">): TurnEnd => {
  const done: TurnEnd = { how: "done", said: m.body, why: null }
  if (m.kind !== "bot-reply" || m.streaming) return done
  const at = m.body.lastIndexOf("\n\n")
  const last = at < 0 ? m.body : m.body.slice(at + 2)
  const said = at < 0 ? "" : m.body.slice(0, at)
  const how = LINES[last]
  if (how) return { how, said, why: null }
  const failed = /^(Failed|Couldn't start this turn): (.+)$/s.exec(last)
  if (!failed) return done
  const why = failed[2]!
  return { how: LIMIT.test(why) ? "limit" : failed[1] === "Failed" ? "failed" : "not-started", said, why }
}

/** `off`: its computer is off; `next`: it does something else first; `starting`: it has it, and nothing shows yet. */
export type WaitingWhy = "off" | "next" | "starting"

/** A written message nobody answered under it. One whose only answer was deleted since was answered: nothing runs. */
export const unanswered = (m: Message) =>
  m.kind === "text" && m.deletedAt === null && m.replyCount === 0 && m.lastReplyAt === null

/** My newest message in a Bot chat (or in one of its Threads), while the Bot hasn't begun to answer it. */
export const waitingOn = (
  store: Store,
  conversationId: string,
  list: ReadonlyArray<Message>,
): { readonly message: Message; readonly botId: string; readonly why: WaitingWhy } | null => {
  const view = store.conversations[conversationId]
  const bot = view?.conversation.kind === "bot-chat" ? view.members.bots[0] : undefined
  // A reply of the Bot answered it, also one that was deleted since.
  const last = list.findLast((m) => m.kind !== "bot-step" && (m.deletedAt === null || sameId(m.authorId, bot?.bot.id)))
  if (!bot || !last || !unanswered(last)) return null
  if (!sameId(last.authorId, store.me?.person.id)) return null
  const state = (store.botStatus[bot.bot.id] ?? bot.status).state
  return {
    message: last,
    botId: bot.bot.id,
    why: state === "off" ? "off" : state === "idle" ? "starting" : "next",
  }
}

const LIST = /^\s*([-*+]|\d+[.)])\s/

/**
 * A Markdown text cut at its blank lines, never inside code or a list. While a Bot writes only the last piece changes,
 * so the others need no parsing and no drawing again. `join("\n\n")` gives the text back.
 */
export const splitBlocks = (text: string): ReadonlyArray<string> => {
  const out: Array<string> = []
  let fence = false
  for (const part of text.split("\n\n")) {
    const before = out.at(-1)
    const on = before !== undefined && (fence || (LIST.test(before) && (LIST.test(part) || /^\s/.test(part))))
    if (on) out[out.length - 1] = `${before}\n\n${part}`
    else out.push(part)
    if ((part.match(/^\s*```/gm)?.length ?? 0) % 2 === 1) fence = !fence
  }
  return out
}
