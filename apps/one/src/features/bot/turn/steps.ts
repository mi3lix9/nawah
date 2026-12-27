// What a Bot's reply is made of: the steps of its turn, the Approval it waits on, and which Approvals of a chat wait.
import { approvalClosed, botHome, botOwnerId, directory, flowIndex, sameId, type Store, whoOf } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { iso, t } from "../../../i18n.ts"

const NONE: ReadonlyArray<Message> = []
/** The list a message is in, read once: its Thread's, or the chat's main flow. */
const flowOf = (store: Store, m: Message) =>
  flowIndex((m.threadRootId === null ? store.messages[m.conversationId] : store.threads[m.threadRootId]) ?? NONE)

/** The steps of a reply's turn. Old data: a root reply's steps sit in its own Thread and name no turn. */
export const stepsOf = (store: Store, m: Message): ReadonlyArray<Message> => {
  const at = (f: ReturnType<typeof flowIndex>) => (m.botTurnId === null ? NONE : (f.steps.get(m.botTurnId) ?? NONE))
  const flow = flowOf(store, m)
  if (m.threadRootId !== null) return at(flow)
  const own = flowIndex(store.threads[m.id] ?? NONE)
  return [...own.loose, ...at(own), ...flow.loose, ...at(flow)]
}

/** The card a reply's turn waits on, if any. */
export const cardOf = (store: Store, m: Message): Message | undefined =>
  m.botTurnId === null
    ? undefined
    : flowOf(store, m).approvals.find((x) => x.botTurnId === m.botTurnId && !approvalClosed(store, x))

/** The Approvals that wait where this one is, oldest first. */
export const waitingBeside = (store: Store, m: Message): ReadonlyArray<Message> =>
  flowOf(store, m).approvals.filter((x) => x.authorId === m.authorId && !approvalClosed(store, x))

/** The Thread an Approval's card is in; null in a main flow, or when that Thread isn't loaded. */
export const threadOfCard = (store: Store, approvalId: string): string | null =>
  Object.entries(store.threads).find(([, list]) => flowIndex(list).approvals.some((m) => m.ref === approvalId))?.[0] ??
  null

/** Nothing was said after it: its buttons still make sense. */
export const isLatest = (store: Store, m: Message): boolean => flowOf(store, m).latest === m.id

/** Whose Bot it is, and its computer, in words. */
export const ownerOf = (store: Store, botId: string) => {
  const ownerId = botOwnerId(store, botId)
  const own = store.bots.find((b) => sameId(b.bot.id, botId))?.bot
  const computer = own ? botHome(store, own).computer : null
  return {
    mine: ownerId !== null && sameId(ownerId, store.me?.person.id),
    owner: ownerId ? iso(whoOf(directory(store), ownerId).name.split(" ")[0]!) : t("approval.theOwner"),
    computer: computer === null ? t("bs.myComputer") : iso(computer),
  }
}
