// Bot summaries (specs/bot-summaries/SPEC.md): what a screen loads and does. The session (session.ts) keeps the Now
// lines, my choices and the live events; these run when a screen opens or a button is pressed.
import {
  groupSettingOf,
  type Source,
  sourcePlace,
  type Store,
  summariesOn,
  withGroupSetting,
  withGroupSettings,
  withMySummaries,
  withPrivateMessages,
} from "@nawah/client"
import type { GroupSummaries, MySummaries } from "@nawah/contracts"
import { t } from "../../i18n.ts"
import type { Session } from "../../session/session.ts"
import { loadUntil } from "../conversation/load.ts"
import { jumpToMessage } from "../conversation/jump.ts"

type Toast = (text: string) => void

// ---- private messages ----------------------------------------------------------------------------------------

/** Only a room or a Chat has a Bot reading it: never a channel's own page or a Bot Chat. */
const mayBeRead = (store: Store, conversationId: string) => {
  const kind = store.conversations[conversationId]?.conversation.kind
  return kind !== "bot-chat" && kind !== "channel"
}

/**
 * Loads what only I see in a conversation I open; answers whether it has Topics. The server makes them from my read
 * mark, so nothing may mark the conversation read before this settles. It always settles: after 3 s at the latest.
 */
export const loadPrivate = (session: Session, conversationId: string): Promise<boolean> => {
  const load = async () => {
    await session.summariesKnown
    const { store } = session.getState()
    if (!summariesOn(store) || !mayBeRead(store, conversationId)) return false
    const list = await session.call("privateMessages.list", { conversationId: conversationId as never })
    session.update((s) => withPrivateMessages(s, conversationId, list))
    return list.some((m) => m.content._tag === "topics")
  }
  return Promise.race([load().catch(() => false), new Promise<boolean>((done) => setTimeout(() => done(false), 3000))])
}

/** Shows the message an item comes from: the pins' and search's jump, to its thread or up the chat to its place. */
export const jumpToSource = async (session: Session, conversationId: string, source: Source, toast: Toast) => {
  const place = () => sourcePlace(session.getState().store, conversationId, source)
  try {
    if (place() === "older") await loadUntil(session, conversationId, (first) => first.seq <= source.seq)
  } catch (e) {
    return toast((e as Error).message)
  }
  const found = place()
  if (found === "gone" || found === "older") return toast(t(found === "gone" ? "sum.gone" : "sum.tooOld"))
  jumpToMessage(session, {
    id: source.messageId,
    conversationId,
    seq: source.seq,
    threadRootId: found === "thread" ? source.threadRootId : null,
  })
}

// ---- settings ------------------------------------------------------------------------------------------------

export type MyChoices = Partial<Pick<MySummaries, "topics" | "nowLine" | "dailyStory">>

export const loadMine = (session: Session, groupId: string) =>
  session
    .call("summaries.mine", { groupId: groupId as never })
    .then((mine) => session.update((s) => withMySummaries(s, groupId, mine)))

/** One of my choices, shown at once; a refused one goes back. */
export const setMine = (session: Session, groupId: string, patch: MyChoices): Promise<void> => {
  const before = session.getState().store.summaries.mine[groupId] ?? null
  if (before) session.update((s) => withMySummaries(s, groupId, { ...before, ...patch }))
  return session.call("summaries.setMine", { groupId: groupId as never, patch }).then(
    (mine) => session.update((s) => withMySummaries(s, groupId, mine)),
    (e: Error) => {
      session.update((s) => withMySummaries(s, groupId, before))
      throw e
    },
  )
}

export const loadGroupSettings = (session: Session, botId: string) =>
  session
    .call("summaries.groupSettings", { botId: botId as never })
    .then((list) => session.update((s) => withGroupSettings(s, botId, list)))

export type GroupPatch = Partial<Pick<GroupSummaries, "enabled" | "minMessages" | "perDay" | "followUps" | "adminOff">>

/** One of a Bot's summary settings in a Group, shown at once; a refused one goes back. */
export const setGroupSetting = (session: Session, botId: string, groupId: string, patch: GroupPatch): Promise<void> => {
  const before = groupSettingOf(session.getState().store, botId, groupId)
  if (before) session.update((s) => withGroupSetting(s, { ...before, ...patch }))
  return session.call("summaries.setGroupSettings", { botId: botId as never, groupId: groupId as never, patch }).then(
    (next) => session.update((s) => withGroupSetting(s, next)),
    (e: Error) => {
      if (before) session.update((s) => withGroupSetting(s, before))
      throw e
    },
  )
}
