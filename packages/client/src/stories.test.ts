import { assert, describe, it } from "@effect/vitest"
import { type HomeRow, type LiveEvent, Message, type Story, storyOwnerKey } from "@nawah/contracts"
import { Schema } from "effect"
import { FakeDb } from "./fake/db.ts"
import { applyLive } from "./live.ts"
import { emptyStore, type Store } from "./store.ts"
import {
  findStory,
  firstUnseenOwner,
  markStoryViewed,
  ownerRing,
  ringOf,
  rowRing,
  rowRings,
  stackRings,
  startIndex,
  storiesOn,
  unknownStoryPeople,
  viewerQueue,
  withPeople,
} from "./stories.ts"
import { directory } from "./select.ts"

const T0 = 1_760_000_000_000
const HOUR = 3_600_000

const seeded = (): { db: FakeDb; store: Store } => {
  const db = new FakeDb(() => T0)
  const store: Store = {
    ...emptyStore,
    me: { person: db.people.get("p_ali")!, status: db.status.get("p_ali")! },
    home: db.homeRows(),
    stories: db.storyBook.feed(),
  }
  return { db, store }
}

const live = (store: Store, event: LiveEvent) => applyLive(store, event, { openConversationId: null })

const chatRowWith = (store: Store, personId: string): HomeRow =>
  store.home.find((r) => r.type === "conversation" && r.members.people[0]?.person.id === personId)!

describe("story selectors", () => {
  it("rings by state: new (blue), Close friends only (green), seen (grey)", () => {
    const { store } = seeded()
    assert.strictEqual(ownerRing(store, "p_hussein", T0), "unseen")
    assert.strictEqual(ownerRing(store, "p_zahraa", T0), "close")
    assert.strictEqual(ownerRing(store, "p_hassan", T0), "seen")
    assert.strictEqual(ownerRing(store, "p_omar", T0), null)
  })

  it("the row lists unseen rings first, and the stack takes its first three", () => {
    const { store } = seeded()
    const rings = rowRings(store, T0)
    assert.strictEqual(rings.at(-1)!.unseen, false)
    assert.isTrue(rings.slice(0, -1).every((r) => r.unseen))
    assert.strictEqual(stackRings(store, T0).length, 3)
    assert.strictEqual(firstUnseenOwner(store, T0), storyOwnerKey(rings[0]!.owner))
  })

  it("a chat row's photo carries the other person's ring; a Group row its Group's", () => {
    const { store } = seeded()
    assert.strictEqual(rowRing(store, chatRowWith(store, "p_hussein"), T0), "unseen")
    const team = store.home.find((r) => r.type === "group" && r.group.id === "g_team")!
    assert.strictEqual(rowRing(store, team, T0), "unseen")
  })

  it("expired stories drop out of rings; a ring with none left is gone", () => {
    const { store } = seeded()
    assert.isNull(ringOf(store, "p_hassan", T0 + 20 * HOUR))
    assert.isNotNull(ringOf(store, "p_hussein", T0 + 20 * HOUR))
  })

  it("a Group I am no longer in, or that was deleted, leaves the row; Undo brings its stories back", () => {
    const { store } = seeded()
    const owners = (s: Store) => rowRings(s, T0).map((r) => storyOwnerKey(r.owner))
    const gone = { ...store, home: store.home.filter((r) => r.type !== "group" || r.group.id !== "g_team") }
    assert.include(owners(store), "g_team")
    assert.notInclude(owners(gone), "g_team")
    assert.notInclude(
      viewerQueue(gone, T0).map((r) => storyOwnerKey(r.owner)),
      "g_team",
    )
    assert.deepStrictEqual(owners({ ...gone, home: store.home }), owners(store))
  })

  it("the viewer plays my ring first, then the row; a ring starts at its first unseen story", () => {
    const { store } = seeded()
    const queue = viewerQueue(store, T0)
    assert.strictEqual(storyOwnerKey(queue[0]!.owner), "p_ali")
    const hussein = ringOf(store, "p_hussein", T0)!
    const viewed = markStoryViewed(store, hussein.stories[0]!)
    assert.strictEqual(startIndex(ringOf(viewed, "p_hussein", T0)!), 1)
  })

  it("Turn off stories hides every ring and the row", () => {
    const { db, store } = seeded()
    const off = live(store, { _tag: "StorySettingsChanged", settings: db.storyBook.setEnabled(false) })
    assert.isFalse(storiesOn(off))
    assert.strictEqual(rowRings(off, T0).length, 0)
    assert.isNull(rowRing(off, chatRowWith(off, "p_hussein"), T0))
  })

  it("no feed (an older server): nothing shows", () => {
    const { store } = seeded()
    const old = { ...store, stories: null }
    assert.isFalse(storiesOn(old))
    assert.strictEqual(viewerQueue(old, T0).length, 0)
  })
})

describe("story people", () => {
  it("ring owners I share no Chat with are named from a Group's member list", () => {
    const { db, store } = seeded()
    const unknown = unknownStoryPeople(store)
    assert.include(unknown, "p_zahraa")
    const next = withPeople(store, db.groupMembers("g_family").people)
    assert.notInclude(unknownStoryPeople(next), "p_zahraa")
    assert.strictEqual(directory(next).get("p_zahraa")!.name, "Zahraa Ali")
  })
})

describe("story live events", () => {
  it("StoryUpserted files a new owner's story into a new ring, then updates it in place", () => {
    const { store } = seeded()
    const base = findStory(store, ringOf(store, "p_hussein", T0)!.stories[0]!.id)!
    const story: Story = {
      ...base,
      id: "st_00000000-0000-7000-8000-000000000001" as Story["id"],
      owner: { _tag: "person", personId: "p_omar" as never },
    }
    const added = live(store, { _tag: "StoryUpserted", story })
    assert.strictEqual(ringOf(added, "p_omar", T0)!.stories.length, 1)
    const seen = live(added, { _tag: "StoryUpserted", story: { ...story, viewed: true } })
    assert.strictEqual(ownerRing(seen, "p_omar", T0), "seen")
    assert.strictEqual(ringOf(seen, "p_omar", T0)!.stories.length, 1)
  })

  it("StoryRemoved drops the story, and an emptied ring leaves the row", () => {
    const { store } = seeded()
    const ring = ringOf(store, "p_hassan", T0)!
    const next = live(store, { _tag: "StoryRemoved", storyId: ring.stories[0]!.id, owner: ring.owner })
    assert.isNull(ringOf(next, "p_hassan", T0))
  })

  it("my own story goes to My story, not the row", () => {
    const { db, store } = seeded()
    const events: Array<LiveEvent> = []
    db.listen((e) => events.push(e))
    db.storyBook.post({
      content: { _tag: "text", text: "hello", background: 3 },
      caption: "",
      audience: { _tag: "closeFriends" },
      groupId: null,
      hours: 6,
      keepOnProfile: false,
      allowSaving: true,
    })
    const next = events.reduce(live, store)
    assert.strictEqual(next.stories!.mine.stories.length, 2)
    assert.isFalse(next.stories!.rings.some((r) => storyOwnerKey(r.owner) === "p_ali"))
  })

  it("Hide stories moves a ring under Hidden, and its chat photo loses the ring", () => {
    const { db, store } = seeded()
    const settings = db.storyBook.hide({ _tag: "person", personId: "p_hussein" as never }, true)
    const next = live(store, { _tag: "StorySettingsChanged", settings })
    assert.isTrue(next.stories!.hidden.some((r) => storyOwnerKey(r.owner) === "p_hussein"))
    assert.isNull(rowRing(next, chatRowWith(next, "p_hussein"), T0))
  })
})

describe("FakeStories", () => {
  it("a reply lands in our 1:1 Chat quoting the story", () => {
    const { db, store } = seeded()
    const story = ringOf(store, "p_mama", T0)!.stories[0]!
    const m = db.storyBook.reply(story.id, "Beautiful!", "client-reply-1")
    assert.strictEqual(m.story?.storyId, story.id)
    assert.strictEqual(m.story?.reaction, null)
    assert.strictEqual(db.storyBook.reply(story.id, "Beautiful!", "client-reply-1").id, m.id)
  })

  it("a reaction marks it seen and posts 'Reacted' to the Chat", () => {
    const { db, store } = seeded()
    const story = ringOf(store, "p_zahraa", T0)!.stories[0]!
    const out = db.storyBook.react(story.id, "🔥")
    assert.strictEqual(out.myReaction, "🔥")
    assert.isTrue(out.viewed)
    const chat = db.openChat("p_zahraa")
    assert.strictEqual(db.messages.get(chat.id)!.at(-1)!.story?.reaction, "🔥")
  })

  it("only my stories show their viewers; others are Forbidden", () => {
    const { db, store } = seeded()
    const mine = store.stories!.mine.stories[0]!
    assert.strictEqual(mine.viewCount, 5)
    assert.strictEqual(db.storyBook.viewers(mine.id, 0, 50)[0]!.personId, "p_hussein")
    const theirs = ringOf(store, "p_hussein", T0)!.stories[0]!
    assert.throws(() => db.storyBook.viewers(theirs.id, 0, 50))
  })

  it("an expired story's quote loses its photo", () => {
    const { db } = seeded()
    const chat = [...db.conversations.values()].find(
      (c) => c.kind === "chat" && db.participants.get(c.id)!.has("p_omar"),
    )!
    const quoted = db.messages.get(chat.id)!.find((m) => m.story !== null)!
    const read = db.read(quoted)
    assert.isTrue(read.story!.expired)
    assert.isNull(read.story!.content)
  })

  it("kept stories show on the profile, my expired ones in the archive", () => {
    const { db } = seeded()
    assert.strictEqual(db.storyBook.profile({ _tag: "person", personId: "p_hussein" as never }, 0, 20).length, 2)
    assert.strictEqual(db.storyBook.archive(0, 20).length, 2)
  })

  it("a Group story needs a Group admin", () => {
    const { db } = seeded()
    const post = (groupId: string) =>
      db.storyBook.post({
        content: { _tag: "text", text: "hi", background: 0 },
        caption: "",
        audience: null,
        groupId,
        hours: 24,
        keepOnProfile: false,
        allowSaving: true,
      })
    assert.throws(() => post("g_book"))
    assert.deepStrictEqual(post("g_team").owner, { _tag: "group", groupId: "g_team" as never })
  })

  it("a message without `story` from an older server decodes to null", () => {
    const { db } = seeded()
    const m = db.messages.values().next().value![0]!
    const { story: _drop, ...old } = Schema.encodeSync(Message)(m)
    assert.isNull(Schema.decodeUnknownSync(Message)(old).story)
  })
})
