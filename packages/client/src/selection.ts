// Select messages (SPEC decision 13): what can be picked, deleted and copied. Pure; web and mobile share it.
import type { Message } from "@nawah/contracts"
import { messageText } from "./html.ts"
import { sameId } from "./live.ts"
import type { Store } from "./store.ts"

/** Only undeleted text and Bot replies can be selected (and so copied, forwarded or deleted). */
export const selectable = (m: Message) => m.deletedAt === null && (m.kind === "text" || m.kind === "bot-reply")

/** Mine, or anyone's as the Group's owner or admin (server: MessageService.delete). */
export const canDeleteAll = (store: Store, messages: ReadonlyArray<Message>): boolean => {
  if (messages.length === 0) return false
  const me = store.me?.person.id
  const role = (m: Message) => {
    const groupId = store.conversations[m.conversationId]?.conversation.groupId
    return groupId ? store.groups[groupId]?.me.role : undefined
  }
  return messages.every((m) => sameId(m.authorId, me) || role(m) === "owner" || role(m) === "admin")
}

/** Oldest first, each as "Name, time:" then its text, blank line between (Telegram's copy). */
export const copyText = (
  messages: ReadonlyArray<Message>,
  name: (memberId: string) => string,
  time: (t: number) => string,
) =>
  [...messages]
    .sort((a, b) => a.seq - b.seq)
    .map((m) => `${name(m.authorId)}, ${time(m.createdAt)}:\n${messageText(m)}`)
    .join("\n\n")
