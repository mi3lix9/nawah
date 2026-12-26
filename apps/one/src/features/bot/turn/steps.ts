// What a Bot's reply is made of: the steps of its turn, the Approval it waits on, and which Approvals of a chat wait.
import { approvalClosed, botHome, botOwnerId, directory, sameId, type Store, whoOf } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { iso, t } from "../../../i18n.ts"

/** The list a message is in: its Thread's, or the chat's main flow. */
const flowOf = (store: Store, m: Message): ReadonlyArray<Message> =>
  m.threadRootId === null ? (store.messages[m.conversationId] ?? []) : (store.threads[m.threadRootId] ?? [])

/** The steps of a reply's turn. Old data: a root reply's steps sit in its own Thread and name no turn. */
export const stepsOf = (store: Store, m: Message): ReadonlyArray<Message> =>
  [...(m.threadRootId === null ? (store.threads[m.id] ?? []) : []), ...flowOf(store, m)].filter(
    (s) => s.kind === "bot-step" && (s.botTurnId ? s.botTurnId === m.botTurnId : m.threadRootId === null),
  )

/** The card a reply's turn waits on, if any. */
export const cardOf = (store: Store, m: Message): Message | undefined =>
  m.botTurnId === null
    ? undefined
    : flowOf(store, m).find((x) => x.kind === "approval" && x.botTurnId === m.botTurnId && !approvalClosed(store, x))

/** The Approvals that wait where this one is, oldest first. */
export const waitingBeside = (store: Store, m: Message): ReadonlyArray<Message> =>
  flowOf(store, m).filter((x) => x.kind === "approval" && x.authorId === m.authorId && !approvalClosed(store, x))

/** Nothing was said after it: its buttons still make sense. */
export const isLatest = (store: Store, m: Message): boolean =>
  flowOf(store, m).findLast((x) => x.kind !== "bot-step" && x.deletedAt === null)?.id === m.id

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
