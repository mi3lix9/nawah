import { DELETED_HANDLE, DELETED_NAME, type Message, type Person } from "@nawah/contracts"
import { setLocale } from "@nawah/ui/i18n"
import { describe, expect, it } from "vitest"
import { shownName } from "./contacts.ts"
import { withoutPerson } from "./deletedAccount.ts"
import { FakeDb } from "./fake/db.ts"
import { deletedGone } from "./live.ts"
import { statusWords } from "./privacy.ts"
import { directory, whoOf } from "./select.ts"
import { type ConversationView, emptyStore, type Store } from "./store.ts"

const id = "p_hussein"
const shell = (was: Person): Person => ({
  ...was,
  handle: DELETED_HANDLE,
  displayName: DELETED_NAME,
  photoUpdatedAt: null,
  contact: null,
  deleted: true,
})
const db = new FakeDb()
const hussein = db.personWithStatus(id)
const base: Message = [...db.messages.values()].flat().find((m) => m.kind === "text" && m.deletedAt === null)!
const message = (over: Partial<Omit<Message, "id" | "authorId">> & { id: string; authorId: string }): Message =>
  ({
    ...base,
    content: null,
    reactions: [],
    mentions: [],
    stickers: [],
    replyTo: null,
    threadRootId: null,
    replyCount: 0,
    channelId: null,
    ...over,
  }) as Message

const mine = message({
  id: "m_mine",
  authorId: "p_ali",
  body: "ask @hussein about it",
  mentions: [{ memberId: id as never, start: 4, end: 12 }],
  reactions: [{ emoji: "👍", memberIds: [id, "p_ali"] as never, sticker: null }],
  replyTo: { id: "m_his" as never, authorId: id as never, excerpt: "secret", deleted: false },
  replyCount: 2,
  story: {
    storyId: "st_1" as never,
    owner: { _tag: "person", personId: id as never },
    content: { _tag: "text", text: "secret", background: 1 } as never,
    expired: false,
    reaction: null,
  },
})
const his = message({ id: "m_his", authorId: id, body: "secret" })
const post = message({ id: "m_post", authorId: id, body: "a post", channelId: "ch_1" as never, signature: "Hussein" })
const replies = [
  message({ id: "m_r1", authorId: id, body: "secret", threadRootId: mine.id }),
  message({ id: "m_r2", authorId: "p_ali", body: "stays", threadRootId: mine.id }),
]
const chat = [...db.conversations.values()].find((c) => c.kind === "chat")!
const room = [...db.conversations.values()].find((c) => c.kind === "room")!
const view = (conversation: typeof chat): ConversationView => ({
  conversation,
  members: { people: [hussein], bots: [], guests: [], former: [] },
  lastReadSeq: 0,
  receipts: [],
})
const store: Store = {
  ...emptyStore,
  conversations: { [chat.id]: view(chat), [room.id]: view(room) },
  messages: { [chat.id]: [mine, his] },
  home: [
    {
      type: "conversation",
      conversation: chat,
      members: { people: [hussein], bots: [], guests: [], former: [] },
      lastMessage: his,
      unread: false,
      mentioned: false,
      mutedUntil: null,
      level: "all",
    },
  ],
  threads: { [mine.id]: replies },
  feed: { all: [post] },
  contacts: [{ ...hussein, person: { ...hussein.person, contact: { name: "My brother" } } }],
  blocked: [hussein],
}

describe("somebody deletes their account while the app is open", () => {
  const next = withoutPerson(store, shell(hussein.person))

  it("their words go, everyone else's stay and lose the name", () => {
    const [kept, gone] = next.messages[chat.id]!
    expect(deletedGone(gone!)).toBe(true)
    expect(JSON.stringify(next)).not.toContain("secret")
    expect(kept).toMatchObject({
      body: "ask @deleted_account about it",
      mentions: [{ memberId: id, start: 4, end: 20 }],
      reactions: [{ memberIds: ["p_ali"] }],
      replyTo: { excerpt: "", deleted: true },
      replyCount: 1,
      story: { content: null, expired: true },
    })
    expect(next.home[0]).toMatchObject({
      lastMessage: { id: "m_mine" },
      members: { people: [{ person: { deleted: true } }] },
    })
    expect(next.threads[mine.id]!.map((m) => m.body)).toEqual(["", "stays"])
    expect(next.feed["all"]![0]).toMatchObject({ body: "a post", authorId: "ch_1", signature: null })
  })

  it("they are out of my lists, still the other half of our Chat, and only the author in a Room", () => {
    expect([next.contacts, next.blocked]).toEqual([[], []])
    expect(next.conversations[chat.id]!.members.people.map((p) => p.person.deleted)).toEqual([true])
    expect(next.conversations[room.id]!.members).toMatchObject({ people: [], former: [{ person: { deleted: true } }] })
  })

  it("they are called a deleted account in the app's language, with no handle to write to", () => {
    const who = () => whoOf(directory({ ...next }), id)
    expect(who()).toMatchObject({ name: "Deleted account", handle: "" })
    setLocale("ar")
    try {
      expect(shownName(shell(hussein.person))).toBe("حساب محذوف")
      expect(statusWords(next, next.people[id]!, 0)).toBe("حُذف هذا الحساب")
    } finally {
      setLocale("en")
    }
  })
})
