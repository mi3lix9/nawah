// Somebody deleted their account while this app was open: one event, and the store looks as the server has it from then
// on (specs/account-deletion/SPEC.md §3). Pure.
import {
  DELETED_NAME,
  GROUP_EVENT_REF,
  type Message,
  type Person,
  type PersonWithStatus,
  type StoryRing,
  unname,
} from "@nawah/contracts"
import { deletedGone, isMainFlow } from "./live.ts"
import type { Store } from "./store.ts"

/** A message as the server gives it once this person is gone. */
const messageWithout = (m: Message, id: string): Message => {
  // What they posted in a Channel is the Channel's own.
  if (m.authorId === (id as string) && m.channelId !== null)
    return { ...m, authorId: m.channelId as never, signature: null }
  const about = m.kind === "system" && m.ref === GROUP_EVENT_REF && m.body.includes(id)
  if (m.authorId === (id as string) || about)
    return {
      ...m,
      body: "",
      content: null,
      linkPreview: null,
      pageImages: [],
      story: null,
      mentions: [],
      stickers: [],
      reactions: [],
      forwardedFrom: null,
      forwardedFromName: null,
      threadTitle: null,
      replyTo: null,
      pinnedAt: null,
      pinnedBy: null,
      deletedAt: m.deletedAt ?? m.createdAt,
    }
  let out = m
  if (m.mentions.some((x) => x.memberId === (id as string))) {
    const { body, mentions, stickers } = unname(m, id)
    out = { ...out, body, mentions, stickers }
  }
  if (m.reactions.some((r) => r.memberIds.includes(id as never)))
    out = {
      ...out,
      reactions: m.reactions
        .map((r) => ({ ...r, memberIds: r.memberIds.filter((x) => x !== (id as string)) }))
        .filter((r) => r.memberIds.length > 0),
    }
  if (m.replyTo?.authorId === (id as string)) out = { ...out, replyTo: { ...m.replyTo, excerpt: "", deleted: true } }
  if (m.forwardedFrom === (id as string)) out = { ...out, forwardedFrom: null }
  if (m.story?.owner._tag === "person" && m.story.owner.personId === (id as string))
    out = { ...out, story: { ...m.story, content: null, expired: true } }
  if (m.pinnedBy === (id as string)) out = { ...out, pinnedAt: null, pinnedBy: null }
  if (m.threadClosedBy === (id as string)) out = { ...out, threadClosedBy: null }
  if (m.content?._tag === "contact" && m.content.contact.memberId === (id as string))
    out = {
      ...out,
      content: { ...m.content, contact: { ...m.content.contact, name: DELETED_NAME, phone: null, email: null } },
    }
  return out
}

/** `PersonChanged` with `deleted`: their words, reactions and Stories go, and what is left of them is `person`. */
export const withoutPerson = (store: Store, person: Person): Store => {
  const id = person.id as string
  const one = (m: Message) => messageWithout(m, id)
  const lists = <K extends string>(all: Readonly<Record<K, ReadonlyArray<Message>>>) =>
    Object.fromEntries(Object.entries<ReadonlyArray<Message>>(all).map(([k, list]) => [k, list.map(one)]))
  const shell: PersonWithStatus = {
    person,
    status: { personId: person.id, presence: "offline", dnd: false, dndUntil: null, custom: null, lastSeen: null },
  }
  const swap = (p: PersonWithStatus) => (p.person.id === person.id ? shell : p)
  const others = (list: ReadonlyArray<PersonWithStatus>) => list.filter((p) => p.person.id !== person.id)
  const threads = lists(store.threads)
  /** A Thread that is loaded says how many replies are left. */
  const counted = (root: Message): Message => {
    const gone = (store.threads[root.id] ?? []).filter(
      (m, i) => m.deletedAt === null && threads[root.id]![i]!.deletedAt !== null && m.kind !== "system",
    ).length
    return gone === 0 ? root : { ...root, replyCount: Math.max(0, root.replyCount - gone) }
  }
  const roots = (all: Readonly<Record<string, ReadonlyArray<Message>>>) =>
    Object.fromEntries(Object.entries(lists(all)).map(([k, list]) => [k, list.map(counted)]))
  /** The row of a Chat goes back to the last message that is still there, among those loaded. */
  const lastOf = (conversationId: string, last: Message): Message | null =>
    deletedGone(last)
      ? ((store.messages[conversationId] ?? []).map(one).findLast((m) => isMainFlow(m) && !deletedGone(m)) ?? null)
      : last
  const channelRows = (all: Store["channels"]): Store["channels"] =>
    Object.fromEntries(
      Object.entries(all).map(([k, row]) => [k, { ...row, lastPost: row.lastPost && one(row.lastPost) }]),
    )
  const rings = (list: ReadonlyArray<StoryRing>) =>
    list
      .filter((r) => r.owner._tag !== "person" || r.owner.personId !== person.id)
      .map((r) => ({ ...r, stories: r.stories.filter((s) => s.authorId !== person.id) }))
      .filter((r) => r.stories.length > 0)
  const { [id]: _presence, ...presence } = store.presence
  return {
    ...store,
    messages: roots(store.messages),
    threadLists: roots(store.threadLists),
    threads,
    roots: Object.fromEntries(Object.entries(store.roots).map(([k, m]) => [k, counted(one(m))])),
    feed: lists(store.feed),
    pins: Object.fromEntries(
      Object.entries(store.pins).map(([k, flow]) => [
        k,
        {
          ...flow,
          pins: flow.pins
            .filter((p) => p.pinnedBy !== id)
            .map((p) => ({ ...p, message: one(p.message) }))
            .filter((p) => p.message.deletedAt === null),
        },
      ]),
    ),
    channels: channelRows(store.channels),
    channelPeeks: channelRows(store.channelPeeks),
    home: store.home.map((row) =>
      row.type === "group"
        ? row
        : {
            ...row,
            members: { ...row.members, people: row.members.people.map(swap) },
            lastMessage: row.lastMessage && lastOf(row.conversation.id, one(row.lastMessage)),
          },
    ),
    conversations: Object.fromEntries(
      Object.entries(store.conversations).map(([k, c]) => {
        const { people, former } = c.members
        // Out of a Room, still the author of what is there; the other half of a Chat.
        const members =
          c.conversation.kind === "chat"
            ? { ...c.members, people: people.map(swap) }
            : { ...c.members, people: others(people), former: [...others(former), shell] }
        return people.some((p) => p.person.id === person.id) || former.some((p) => p.person.id === person.id)
          ? [k, { ...c, members }]
          : [k, c]
      }),
    ),
    // Whoever is known from nowhere else.
    people: { ...store.people, [id]: shell },
    contacts: others(store.contacts),
    blocked: others(store.blocked),
    inbox: store.inbox.filter((i) => i.actorId !== id),
    presence,
    stories: store.stories && {
      ...store.stories,
      rings: rings(store.stories.rings),
      hidden: rings(store.stories.hidden),
    },
  }
}
