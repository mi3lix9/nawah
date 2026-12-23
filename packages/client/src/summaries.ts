// Bot summaries (specs/bot-summaries/SPEC.md) for views on any platform: folding the summaries stream and its loads
// into the store, which Now line a chat shows, and where the messages only I see sit in a timeline. Pure, no DOM.
import type {
  GroupSummaries,
  HomeRow,
  Message,
  MySummaries,
  NowLine,
  PrivateMessage,
  SummariesRule,
  SummaryEvent,
} from "@nawah/contracts"
import { homeRowPreview } from "./select.ts"
import { type AskedBot, type AskProblem, type FollowUps, NO_SUMMARIES, type Store, type SummaryState } from "./store.ts"

/** The server has summaries and allows them. False: ask nothing and show nothing. */
export const summariesOn = (store: Store): boolean => store.summaries.rule !== "off"

// ---- appliers ------------------------------------------------------------------------------------------------

/** While summaries are off nothing goes in: an answer or event that was on its way changes nothing. */
const patch = (store: Store, next: Partial<SummaryState>): Store =>
  summariesOn(store) ? settleAskBox({ ...store, summaries: { ...store.summaries, ...next } }) : store

const without = <T>(record: Readonly<Record<string, T>>, key: string): Readonly<Record<string, T>> => {
  if (!(key in record)) return record
  const { [key]: _gone, ...rest } = record
  return rest
}

/** What the server said it allows. Off forgets everything. */
export const withSummariesRule = (store: Store, rule: SummariesRule): Store =>
  store.summaries.rule === rule
    ? store
    : rule === "off"
      ? settleAskBox({ ...store, summaries: NO_SUMMARIES })
      : { ...store, summaries: { ...store.summaries, rule } }

/** Keeps the private messages of the open conversation only: the others load again when they open. */
export const onlyPrivateOf = (store: Store, conversationId: string | null): Store => {
  const kept = conversationId === null ? undefined : store.summaries.privateMessages[conversationId]
  return patch(store, { privateMessages: conversationId !== null && kept ? { [conversationId]: kept } : {} })
}

/** Every Now line I may see, as `summaries.nowLines` answered. */
export const withNowLines = (store: Store, lines: ReadonlyArray<NowLine>): Store =>
  patch(store, { nowLines: Object.fromEntries(lines.map((l) => [l.conversationId, l])) })

const inOrder = (list: ReadonlyArray<PrivateMessage>) =>
  [...list].sort((a, b) => a.afterSeq - b.afterSeq || a.createdAt - b.createdAt)

export const withPrivateMessages = (store: Store, conversationId: string, list: ReadonlyArray<PrivateMessage>): Store =>
  patch(store, { privateMessages: { ...store.summaries.privateMessages, [conversationId]: inOrder(list) } })

export const upsertPrivateMessage = (store: Store, m: PrivateMessage): Store =>
  withPrivateMessages(store, m.conversationId, [
    ...privateMessagesOf(store, m.conversationId).filter((x) => x.id !== m.id),
    m,
  ])

export const removePrivateMessage = (store: Store, conversationId: string, id: string): Store =>
  withPrivateMessages(
    store,
    conversationId,
    privateMessagesOf(store, conversationId).filter((x) => x.id !== id),
  )

export const withGroupSettings = (store: Store, botId: string, list: ReadonlyArray<GroupSummaries>): Store =>
  patch(store, { groupSettings: { ...store.summaries.groupSettings, [botId]: list } })

/** One Group's settings of a Bot, as `summaries.setGroupSettings` answered. */
export const withGroupSetting = (store: Store, g: GroupSummaries): Store =>
  withGroupSettings(store, g.botId, [
    ...(store.summaries.groupSettings[g.botId] ?? []).filter((x) => x.groupId !== g.groupId),
    g,
  ])

export const withMySummaries = (store: Store, groupId: string, mine: MySummaries | null): Store =>
  patch(store, { mine: { ...store.summaries.mine, [groupId]: mine } })

/** Folds one event of the summaries stream into the store. */
export const applySummary = (store: Store, event: SummaryEvent): Store => {
  switch (event._tag) {
    case "PrivateMessageUpserted":
      return upsertPrivateMessage(store, event.message)
    case "PrivateMessageRemoved":
      return removePrivateMessage(store, event.conversationId, event.id)
    case "NowLineChanged": {
      const { nowLines } = store.summaries
      return patch(store, {
        nowLines: event.line
          ? { ...nowLines, [event.conversationId]: event.line }
          : without(nowLines, event.conversationId),
      })
    }
    case "Changed": {
      const { changes } = store.summaries
      return patch(store, { changes: { ...changes, [event.what]: (changes[event.what] ?? 0) + 1 } })
    }
  }
}

/** A conversation I can no longer see takes my private questions there along. */
export const forgetFollowUps = (f: FollowUps, conversationId: string): FollowUps => ({
  box: f.box?.conversationId === conversationId ? null : f.box,
  closed: f.closed?.bot.conversationId === conversationId ? null : f.closed,
  drafts: without(f.drafts, conversationId),
  pending: f.pending.filter((a) => a.bot.conversationId !== conversationId),
})

/** A conversation I can no longer see takes its line and its private messages along. */
export const forgetSummaries = (s: SummaryState, conversationId: string): SummaryState => ({
  ...s,
  nowLines: without(s.nowLines, conversationId),
  privateMessages: without(s.privateMessages, conversationId),
})

export const forgetGroupSummaries = (s: SummaryState, groupId: string): SummaryState => ({
  ...s,
  mine: without(s.mine, groupId),
})

// ---- the Now line --------------------------------------------------------------------------------------------

/** The newest message of a room, once its messages are loaded. */
const lastOf = (store: Store, conversationId: string) => store.messages[conversationId]?.at(-1)

/** Nothing newer than what the line covers. A room whose messages aren't loaded can't tell, so it shows no line. */
const isCurrent = (line: NowLine, last: Pick<Message, "seq"> | null | undefined) =>
  last != null && last.seq <= line.throughSeq

const groupIdOf = (store: Store, conversationId: string): string | null =>
  store.conversations[conversationId]?.conversation.groupId ?? null

/** When a room was last written in, its threads included, as far as it is loaded. */
const activityOf = (store: Store, conversationId: string) =>
  (store.messages[conversationId] ?? []).reduce((at, m) => Math.max(at, m.createdAt, m.lastReplyAt ?? 0), 0)

/**
 * The line a chat's row shows in place of its last message; null: the row as always. Live activity (typing, a Bot at
 * work or waiting) is newer than any line. In a Group with several rooms, a room where someone waits on me comes first;
 * otherwise a line shows only for the room written in last, since any other would say less than the row does today.
 */
export const nowLineOf = (store: Store, row: HomeRow): NowLine | null => {
  const { nowLines } = store.summaries
  if (row.type === "conversation") {
    const line = nowLines[row.conversation.id]
    return line && isCurrent(line, row.lastMessage) && homeRowPreview(store, row).tone === "muted" ? line : null
  }
  // A Bot that waits for my OK comes before any line.
  if (store.summaries.mine[row.group.id]?.nowLine === false || homeRowPreview(store, row).tone !== "muted") return null
  const inGroup = (id: string) => id === row.singleRoomConversationId || groupIdOf(store, id) === row.group.id
  const newest = Math.max(
    row.lastActivityAt,
    ...Object.keys(store.messages).flatMap((id) => (inGroup(id) ? [activityOf(store, id)] : [])),
  )
  const [first] = Object.values(nowLines)
    .filter((l) => inGroup(l.conversationId) && isCurrent(l, lastOf(store, l.conversationId)))
    .map((line) => ({ line, at: activityOf(store, line.conversationId) }))
    .filter(({ line, at }) => line.needsMe || line.conversationId === row.singleRoomConversationId || at >= newest)
    .sort((a, b) => Number(b.line.needsMe) - Number(a.line.needsMe) || b.at - a.at)
  return first?.line ?? null
}

/**
 * Rooms with a line, whose messages have to be loaded for it: once to show it, and again after every reconnect, when
 * what is cached may miss newer messages. A Chat's row carries its last message.
 */
export const linesToCheck = (store: Store): ReadonlyArray<string> => {
  const chats = new Set(store.home.flatMap((r) => (r.type === "conversation" ? [r.conversation.id as string] : [])))
  return Object.keys(store.summaries.nowLines).filter((id) => !chats.has(id))
}

// ---- private messages ----------------------------------------------------------------------------------------

const NONE: ReadonlyArray<PrivateMessage> = []

export const privateMessagesOf = (store: Store, conversationId: string): ReadonlyArray<PrivateMessage> =>
  store.summaries.privateMessages[conversationId] ?? NONE

export interface PlacedPrivate {
  /** messageId → the private messages right above it. */
  readonly above: ReadonlyMap<string, ReadonlyArray<PrivateMessage>>
  /** Under the last message. */
  readonly end: ReadonlyArray<PrivateMessage>
}

/**
 * Where a timeline shows my private messages: each above the first message after its place. "Topics" made for this
 * visit goes to the unread divider itself, even when a notice that isn't unread comes between. Loose ends have a place
 * of their own (above the message box), so they are left out, and so is a "topics" with nothing left in it.
 * `older`: there may be older messages than `shown`, so what belongs before the first of them waits for those.
 */
export const placePrivate = (
  shown: ReadonlyArray<Pick<Message, "id" | "seq">>,
  list: ReadonlyArray<PrivateMessage>,
  /** The divider's message, and my read mark as it was when I opened the conversation. */
  divider: { readonly messageId: string; readonly readSeq: number } | null = null,
  older = false,
): PlacedPrivate => {
  const above = new Map<string, ReadonlyArray<PrivateMessage>>()
  const end: Array<PrivateMessage> = []
  const first = divider && shown.find((m) => m.id === divider.messageId)
  for (const p of list) {
    if (p.content._tag === "loose-end" || (p.content._tag === "topics" && p.content.items.length === 0)) continue
    const atDivider =
      p.content._tag === "topics" && divider && first && p.afterSeq >= divider.readSeq && p.afterSeq < first.seq
    if (!atDivider && older && shown[0] && p.afterSeq < shown[0].seq) continue
    const at = atDivider ? first : shown.find((m) => m.seq > p.afterSeq)
    if (at) above.set(at.id, [...(above.get(at.id) ?? []), p])
    else end.push(p)
  }
  return { above, end }
}

/** A message an item or an answer comes from. */
export interface Source {
  readonly messageId: string
  readonly seq: number
  readonly threadRootId: string | null
}

/**
 * How to show a source: open its thread, go to it, load older messages first ("older"), or not at all: its place is
 * loaded and it isn't there ("gone").
 */
export const sourcePlace = (store: Store, conversationId: string, s: Source): "thread" | "here" | "older" | "gone" => {
  const list = store.messages[conversationId] ?? []
  if (list.some((m) => m.id === s.messageId)) return "here"
  if (s.threadRootId !== null) return "thread"
  return list.length === 0 || s.seq < list[0]!.seq ? "older" : "gone"
}

/**
 * Why I can't ask this Bot in its conversation; null: I can. In a Chat it is my own Bot, and only the server knows when
 * another one took over: it refuses the question then.
 */
export const askProblem = (store: Store, bot: Pick<AskedBot, "conversationId" | "botId">): AskProblem | null => {
  if (!summariesOn(store)) return "off"
  const groupId = groupIdOf(store, bot.conversationId)
  if (groupId === null) return null
  const mine = store.summaries.mine[groupId]
  return mine?.botId !== bot.botId ? "changed" : mine.followUps ? null : "off"
}

export const withFollowUps = (store: Store, next: Partial<FollowUps>): Store => ({
  ...store,
  followUps: { ...store.followUps, ...next },
})

/** The Bot named in the private box can't be asked any more: the box closes and says why. What I wrote stays a draft. */
const settleAskBox = (store: Store): Store => {
  const { box } = store.followUps
  if (!box) return store
  const groupId = groupIdOf(store, box.conversationId)
  // My choices there aren't loaded: nothing says it changed.
  if (summariesOn(store) && groupId !== null && store.summaries.mine[groupId] === undefined) return store
  const why = askProblem(store, box)
  return why === null ? store : withFollowUps(store, { box: null, closed: { bot: box, why } })
}

// ---- settings ------------------------------------------------------------------------------------------------

/** A Bot's summary settings in one Group; undefined until loaded, or when I may not read them. */
export const groupSettingOf = (store: Store, botId: string, groupId: string): GroupSummaries | undefined =>
  store.summaries.groupSettings[botId]?.find((g) => g.groupId === groupId)

/** A picker's numbers, with the one in use among them. */
export const choicesWith = (choices: ReadonlyArray<number>, current: number): ReadonlyArray<number> =>
  choices.includes(current) ? choices : [...choices, current].sort((a, b) => a - b)

export const READING_MIN_CHOICES: ReadonlyArray<number> = [10, 20, 30, 50, 100, 200]
export const READINGS_PER_DAY_CHOICES: ReadonlyArray<number> = [1, 3, 5, 10, 20, 48]
