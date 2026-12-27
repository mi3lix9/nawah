// My chat with a person, from the chat list.
import type { Store } from "@nawah/client"
import type { HomeRow } from "@nawah/contracts"

type ChatRow = Extract<HomeRow, { type: "conversation" }>

export const chatRowWith = (store: Store, personId: string): ChatRow | null =>
  store.home.find(
    (r): r is ChatRow =>
      r.type === "conversation" &&
      r.conversation.kind === "chat" &&
      r.members.people.some((p) => p.person.id === personId),
  ) ?? null

/** Its conversation; null: we haven't written to each other. */
export const chatWith = (store: Store, personId: string): string | null =>
  personId === store.me?.person.id ? null : (chatRowWith(store, personId)?.conversation.id ?? null)
