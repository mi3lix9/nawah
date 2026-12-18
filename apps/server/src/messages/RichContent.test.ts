import { it } from "@effect/vitest"
import type { LiveEvent, Message, NewContent } from "@nawah/contracts"
import { Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { flush, groupWith, listen, makeTestApp, person, send } from "../../test/support.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { MediaService, UPLOADS_PER_MINUTE } from "../media/MediaService.ts"
import { Remote } from "../media/Remote.ts"
import { asMember } from "../util.ts"
import { MessageService, RATE_LIMIT } from "./MessageService.ts"
import { TestApp } from "../../test/support.ts"

const place: NewContent = {
  _tag: "location",
  location: { latitude: 24.7, longitude: 46.7, title: "Cafe Nawah", address: null },
}

it.layer(TestApp, { timeout: 120_000 })("rich content: location and contact", (it) => {
  it.effect("a location and a contact are sent, stored, and read back on every path", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const c = room!.conversationId

      const loc = yield* send(ann!.id, c, "", { content: place })
      expect(loc).toMatchObject({ body: "", content: place })
      const card = yield* send(ann!.id, c, "call him", {
        content: {
          _tag: "contact",
          contact: { name: "Ben", phone: "+966500000000", email: null, memberId: asMember(ben!.id) },
        },
      })
      expect(card.content).toMatchObject({ _tag: "contact" })

      const listed = yield* messages.list(ben!.id, c, null, 10)
      expect(listed.map((m) => m.content?._tag)).toEqual(["location", "contact"])
      expect(listed[1]!.body).toBe("call him")
      const found = yield* messages.search(ben!.id, c, "call", 10)
      expect(found[0]!.content?._tag).toBe("contact")
    }),
  )

  it.effect("Invalid: empty body without content, a contact with no way to reach it", () =>
    Effect.gen(function* () {
      const {
        people: [ann],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const c = room!.conversationId
      expect((yield* Effect.flip(send(ann!.id, c, ""))) as { _tag: string }).toMatchObject({ _tag: "Invalid" })
      const bare = { _tag: "contact", contact: { name: "X", phone: null, email: null, memberId: null } } as const
      expect((yield* Effect.flip(send(ann!.id, c, "", { content: bare }))) as { _tag: string }).toMatchObject({
        _tag: "Invalid",
      })
    }),
  )
})

const poll = (over: Partial<Extract<NewContent, { _tag: "poll" }>["poll"]> = {}): NewContent => ({
  _tag: "poll",
  poll: {
    question: "Lunch?",
    options: [
      { id: "a", text: "Pizza" },
      { id: "b", text: "Sushi" },
      { id: "c", text: "Tacos" },
    ],
    multiple: false,
    anonymous: false,
    ...over,
  },
})
const tally = (m: Message) => (m.content?._tag === "poll" ? m.content : null)!

it.layer(TestApp, { timeout: 120_000 })("rich content: polls", (it) => {
  it.effect("votes replace each other; each reader sees only their own `mine`; events are per person", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const c = room!.conversationId
      const annSeen = yield* listen(ann!.id)
      const benSeen = yield* listen(ben!.id)
      const m = yield* send(ann!.id, c, "", { content: poll() })
      expect(tally(m)).toMatchObject({ voters: 0, mine: [], closed: false })

      const v1 = yield* messages.vote(ben!.id, m.id, ["a"] as never)
      expect(tally(v1)).toMatchObject({ voters: 1, mine: ["a"] })
      const v2 = yield* messages.vote(ben!.id, m.id, ["b"] as never)
      expect(tally(v2).tallies.map((t) => t.count)).toEqual([0, 1, 0])
      expect(tally(v2).tallies[1]!.memberIds).toEqual([ben!.id])

      const [forAnn] = yield* messages.list(ann!.id, c, null, 10)
      const [forBen] = yield* messages.list(ben!.id, c, null, 10)
      expect([tally(forAnn!).mine, tally(forBen!).mine]).toEqual([[], ["b"]])
      yield* flush
      const last = (seen: Array<LiveEvent>) =>
        tally((seen.filter((e) => e._tag === "MessageUpserted").at(-1) as { message: Message }).message)
      expect([last(annSeen).mine, last(benSeen).mine]).toEqual([[], ["b"]])

      const none = yield* messages.vote(ben!.id, m.id, [])
      expect(tally(none)).toMatchObject({ voters: 0, mine: [] })
    }),
  )

  it.effect("an anonymous poll never lists who voted, in a list or an event", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const c = room!.conversationId
      const seen = yield* listen(ann!.id)
      const m = yield* send(ann!.id, c, "", { content: poll({ anonymous: true, multiple: true }) })
      yield* messages.vote(ben!.id, m.id, ["a", "c"] as never)
      yield* messages.vote(ann!.id, m.id, ["a"] as never)
      yield* flush
      const [listed] = yield* messages.list(ann!.id, c, null, 10)
      expect(tally(listed!)).toMatchObject({ voters: 2, mine: ["a"] })
      expect(tally(listed!).tallies.map((t) => [t.count, t.memberIds])).toEqual([
        [2, []],
        [0, []],
        [1, []],
      ])
      const events = seen.flatMap((e) => (e._tag === "MessageUpserted" ? [e.message] : []))
      expect(events.length).toBeGreaterThan(2)
      for (const e of events) expect(tally(e).tallies.every((t) => t.memberIds.length === 0)).toBe(true)
    }),
  )

  it.effect(
    "deny: a stranger, an unknown option, two answers in a single poll, a closed poll, a non-author closing",
    () =>
      Effect.gen(function* () {
        const messages = yield* MessageService
        const {
          people: [ann, ben],
          rooms: [room],
        } = yield* groupWith(["ann", "ben"])
        const outsider = yield* person("zed")
        const m = yield* send(ann!.id, room!.conversationId, "", { content: poll() })
        const tag = (e: unknown) => (e as { _tag: string })._tag
        expect(tag(yield* Effect.flip(messages.vote(outsider.id, m.id, ["a"] as never)))).toBe("NotFound")
        expect(tag(yield* Effect.flip(messages.closePoll(outsider.id, m.id)))).toBe("NotFound")
        expect(tag(yield* Effect.flip(messages.vote(ben!.id, m.id, ["zzz"] as never)))).toBe("Invalid")
        expect(tag(yield* Effect.flip(messages.vote(ben!.id, m.id, ["a", "b"] as never)))).toBe("Invalid")
        expect(tag(yield* Effect.flip(messages.closePoll(ben!.id, m.id)))).toBe("Forbidden")
        expect(tally(yield* messages.closePoll(ann!.id, m.id)).closed).toBe(true)
        expect(tag(yield* Effect.flip(messages.vote(ben!.id, m.id, ["a"] as never)))).toBe("Invalid")
        // Closing again is a no-op.
        expect(tally(yield* messages.closePoll(ann!.id, m.id)).closed).toBe(true)
        // Not a poll / deleted.
        const text = yield* send(ann!.id, room!.conversationId, "hi")
        expect(tag(yield* Effect.flip(messages.vote(ben!.id, text.id, ["a"] as never)))).toBe("Invalid")
      }),
  )

  it.effect("two concurrent votes by one member on a single-choice poll leave exactly one row", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      for (let i = 0; i < 10; i++) {
        const m = yield* send(ann!.id, room!.conversationId, "", { content: poll() })
        yield* Effect.all(
          [messages.vote(ben!.id, m.id, ["a"] as never), messages.vote(ben!.id, m.id, ["b"] as never)],
          { concurrency: "unbounded" },
        )
        const rows = yield* sql`SELECT 1 FROM poll_votes WHERE message_id = ${m.id} AND member_id = ${ben!.id}`
        expect(rows).toHaveLength(1)
      }
    }),
  )

  it.effect("delete clears the poll's votes and content", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const m = yield* send(ann!.id, room!.conversationId, "", { content: poll() })
      yield* messages.vote(ben!.id, m.id, ["a"] as never)
      yield* messages.delete(ann!.id, m.id)
      const [gone] = yield* messages.list(ben!.id, room!.conversationId, null, 10)
      expect(gone).toMatchObject({ content: null, body: "" })
      expect(yield* sql`SELECT 1 FROM poll_votes WHERE message_id = ${m.id}`).toHaveLength(0)
      expect(((yield* Effect.flip(messages.vote(ben!.id, m.id, ["a"] as never))) as { _tag: string })._tag).toBe(
        "Invalid",
      )
    }),
  )

  it.effect("Invalid: options or items with the same id", () =>
    Effect.gen(function* () {
      const {
        people: [ann],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const c = room!.conversationId
      const dup = poll({
        options: [
          { id: "a", text: "x" },
          { id: "a", text: "y" },
        ] as never,
      })
      expect(((yield* Effect.flip(send(ann!.id, c, "", { content: dup }))) as { _tag: string })._tag).toBe("Invalid")
      const todo: NewContent = {
        _tag: "todo",
        todo: {
          title: "t",
          items: [
            { id: "i", text: "x" },
            { id: "i", text: "y" },
          ] as never,
          othersCanMark: true,
        },
      }
      expect(((yield* Effect.flip(send(ann!.id, c, "", { content: todo }))) as { _tag: string })._tag).toBe("Invalid")
    }),
  )
})

const list = (othersCanMark: boolean): NewContent => ({
  _tag: "todo",
  todo: {
    title: "Trip",
    items: [
      { id: "i1", text: "Tickets" },
      { id: "i2", text: "Hotel" },
    ] as never,
    othersCanMark,
  },
})
const done = (m: Message) => (m.content?._tag === "todo" ? m.content.done : null)!

it.layer(TestApp, { timeout: 120_000 })("rich content: to-do lists", (it) => {
  it.effect("the author marks and unmarks; marking again changes nothing; others are refused unless allowed", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const outsider = yield* person("zed")
      const c = room!.conversationId
      const mine = yield* send(ann!.id, c, "", { content: list(false) })
      const tag = (e: unknown) => (e as { _tag: string })._tag
      const first = yield* messages.mark(ann!.id, mine.id, "i1" as never, true)
      expect(done(first)).toMatchObject([{ itemId: "i1", by: ann!.id }])
      expect(done(yield* messages.mark(ann!.id, mine.id, "i1" as never, true))).toHaveLength(1)
      expect(tag(yield* Effect.flip(messages.mark(ben!.id, mine.id, "i2" as never, true)))).toBe("Forbidden")
      expect(tag(yield* Effect.flip(messages.mark(outsider.id, mine.id, "i2" as never, true)))).toBe("NotFound")
      expect(tag(yield* Effect.flip(messages.mark(ann!.id, mine.id, "nope" as never, true)))).toBe("Invalid")
      expect(done(yield* messages.mark(ann!.id, mine.id, "i1" as never, false))).toEqual([])

      const open = yield* send(ann!.id, c, "", { content: list(true) })
      expect(done(yield* messages.mark(ben!.id, open.id, "i2" as never, true))).toMatchObject([
        { itemId: "i2", by: ben!.id },
      ])
      yield* messages.delete(ann!.id, open.id)
      expect(tag(yield* Effect.flip(messages.mark(ben!.id, open.id, "i1" as never, true)))).toBe("Invalid")
    }),
  )

  it.effect("two people marking the same item at once: exactly one mark, by one of them", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const m = yield* send(ann!.id, room!.conversationId, "", { content: list(true) })
      yield* Effect.all(
        [messages.mark(ann!.id, m.id, "i1" as never, true), messages.mark(ben!.id, m.id, "i1" as never, true)],
        { concurrency: "unbounded" },
      )
      const [after] = yield* messages.list(ann!.id, room!.conversationId, null, 10)
      expect(done(after!)).toHaveLength(1)
      expect([ann!.id, ben!.id]).toContain(done(after!)[0]!.by)
    }),
  )
})

// ── media ───────────────────────────────────────────────────────────────────────────────────────

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
let fetches = 0
const fakeInternet = Layer.succeed(
  Remote,
  Remote.of({
    resolve: (host) => (host === "img.example" ? Effect.succeed(["93.184.216.34"]) : Effect.succeed(["10.0.0.9"])),
    get: ({ url }) => {
      fetches++
      return url.pathname === "/page"
        ? Effect.succeed({
            status: 200,
            location: null,
            contentType: "text/html",
            body: new TextEncoder().encode("<html>"),
          })
        : Effect.succeed({ status: 200, location: null, contentType: "image/png", body: PNG })
    },
  }),
)

const uploaded = (member: string, name: string, type = "image/png", meta: object = {}) =>
  Effect.flatMap(Effect.service(MediaService), (m) => m.upload(member, type, PNG, { name, ...meta } as never))
const album = (...ids: Array<string>): NewContent => ({
  _tag: "media",
  items: ids.map((mediaId) => ({ _tag: "upload", mediaId })) as never,
})
const tagOf = (e: unknown) => (e as { _tag: string })._tag

it.layer(makeTestApp(PhotoStore.layerMemory, { remote: fakeInternet }), { timeout: 120_000 })(
  "rich content: media",
  (it) => {
    it.effect("an album of the sender's own uploads is sent, listed with its media, and summarised in a quote", () =>
      Effect.gen(function* () {
        const messages = yield* MessageService
        const {
          people: [ann, ben],
          rooms: [room],
        } = yield* groupWith(["ann", "ben"])
        const c = room!.conversationId
        const [a, b] = [yield* uploaded(ann!.id, "a.png"), yield* uploaded(ann!.id, "b.png")]
        const sent = yield* send(ann!.id, c, "holiday", { content: album(a.id, b.id) })
        expect(sent.content).toMatchObject({ _tag: "media", items: [{ id: a.id, kind: "image" }, { id: b.id }] })
        const [listed] = yield* messages.list(ben!.id, c, null, 10)
        expect(listed!.content).toEqual(sent.content)
        const reply = yield* send(ben!.id, c, "nice", { replyToId: sent.id })
        expect(reply.replyTo!.excerpt).toBe("📷 2 photos holiday")
        const voice = yield* uploaded(ann!.id, "v", "audio/ogg", { kind: "voice", durationMs: 12000 })
        const v = yield* send(ann!.id, c, "", { content: album(voice.id) })
        expect((yield* send(ben!.id, c, "x", { replyToId: v.id })).replyTo!.excerpt).toBe("🎤 Voice message (0:12)")
      }),
    )

    it.effect("deny: another member's media, an unknown id", () =>
      Effect.gen(function* () {
        const {
          people: [ann, ben],
          rooms: [room],
        } = yield* groupWith(["ann", "ben"])
        const c = room!.conversationId
        const bens = yield* uploaded(ben!.id, "mine.png")
        expect(tagOf(yield* Effect.flip(send(ann!.id, c, "", { content: album(bens.id) })))).toBe("NotFound")
        expect(
          tagOf(
            yield* Effect.flip(send(ann!.id, c, "", { content: album("md_00000000-0000-0000-0000-000000000000") })),
          ),
        ).toBe("NotFound")
        // Ben may still send his own.
        expect((yield* send(ben!.id, c, "", { content: album(bens.id) })).content).not.toBeNull()
      }),
    )

    it.effect("album rules: images and videos mix, files only with files, a voice message alone, no repeats", () =>
      Effect.gen(function* () {
        const {
          people: [ann],
          rooms: [room],
        } = yield* groupWith(["ann", "ben"])
        const c = room!.conversationId
        const img = yield* uploaded(ann!.id, "i.png")
        const vid = yield* uploaded(ann!.id, "v.mp4", "video/mp4")
        const file = yield* uploaded(ann!.id, "f.zip", "application/zip")
        const voice = yield* uploaded(ann!.id, "r", "audio/ogg", { kind: "voice" })
        const song = yield* uploaded(ann!.id, "s.mp3", "audio/mpeg")
        const ok = (...ids: Array<string>) => send(ann!.id, c, "", { content: album(...ids) })
        const bad = (...ids: Array<string>) => Effect.map(Effect.flip(ok(...ids)), tagOf)
        yield* ok(img.id, vid.id)
        yield* ok(file.id)
        expect(yield* bad(img.id, file.id)).toBe("Invalid")
        expect(yield* bad(voice.id, img.id)).toBe("Invalid")
        expect(yield* bad(song.id, file.id)).toBe("Invalid")
        expect(yield* bad(img.id, img.id)).toBe("Invalid")
      }),
    )

    it.effect("a remote image is fetched once, kept, cached for 24 h, and refetched after", () =>
      Effect.gen(function* () {
        const messages = yield* MessageService
        const {
          people: [ann, ben],
          rooms: [room],
        } = yield* groupWith(["ann", "ben"])
        const c = room!.conversationId
        const remote = (path: string): NewContent => ({
          _tag: "media",
          items: [{ _tag: "url", url: `https://img.example${path}` }] as never,
        })
        fetches = 0
        const first = yield* send(ann!.id, c, "", { content: remote("/cat.png") })
        expect(first.content).toMatchObject({
          _tag: "media",
          items: [{ kind: "image", contentType: "image/png", name: "cat.png" }],
        })
        // Another person sending the same URL shares the kept copy and its row.
        const second = yield* send(ben!.id, c, "", { content: remote("/cat.png") })
        expect(fetches).toBe(1)
        const id = (m: Message) => (m.content?._tag === "media" ? m.content.items[0]!.id : null)
        expect(id(second)).toBe(id(first))
        // The message stores the kept media, not the URL.
        const sql = yield* SqlClient.SqlClient
        const [stored] = yield* sql<{ content: unknown }>`SELECT content FROM messages WHERE id = ${first.id}`
        expect(stored!.content).toEqual({ _tag: "media", items: [{ _tag: "upload", mediaId: id(first) }] })
        // The cached copy is now a day and an hour old.
        yield* sql`UPDATE media SET fetched_at = fetched_at - ${25 * 3_600_000} WHERE source_url_hash IS NOT NULL`
        yield* send(ann!.id, c, "", { content: remote("/cat.png") })
        expect(fetches).toBe(2)
        expect(tagOf(yield* Effect.flip(send(ann!.id, c, "", { content: remote("/page") })))).toBe("Invalid")
        const err = (yield* Effect.flip(
          send(ann!.id, c, "", {
            content: { _tag: "media", items: [{ _tag: "url", url: "https://evil.example/x.png" }] } as never,
          }),
        )) as { message: string }
        expect(err.message).toContain("https://evil.example/x.png")
        void messages
      }),
    )

    it.effect("a rate-limited send makes no remote fetch", () =>
      Effect.gen(function* () {
        const {
          people: [ann],
          rooms: [room],
        } = yield* groupWith(["ann", "ben"])
        const c = room!.conversationId
        for (let i = 0; i < RATE_LIMIT.messages; i++) yield* send(ann!.id, c, `m${i}`)
        fetches = 0
        const refused = yield* Effect.flip(
          send(ann!.id, c, "", {
            content: { _tag: "media", items: [{ _tag: "url", url: "https://img.example/rl.png" }] } as never,
          }),
        )
        expect(tagOf(refused)).toBe("RateLimited")
        expect(fetches).toBe(0)
      }),
    )

    it.effect("each remote fetch counts against the member's upload limit; a cached URL does not", () =>
      Effect.gen(function* () {
        const media = yield* MediaService
        const {
          people: [ann],
          rooms: [room],
        } = yield* groupWith(["ann", "ben"])
        const c = room!.conversationId
        const remote = (path: string): NewContent => ({
          _tag: "media",
          items: [{ _tag: "url", url: `https://img.example${path}` }] as never,
        })
        yield* send(ann!.id, c, "", { content: remote("/kept.png") })
        for (let i = 0; i < UPLOADS_PER_MINUTE - 1; i++) yield* media.admit(ann!.id)
        fetches = 0
        yield* send(ann!.id, c, "", { content: remote("/kept.png") })
        expect(fetches).toBe(0)
        expect(tagOf(yield* Effect.flip(send(ann!.id, c, "", { content: remote("/new.png") })))).toBe("RateLimited")
        expect(fetches).toBe(0)
      }),
    )

    it.effect("edit changes only the caption; delete clears content; forward copies the same media", () =>
      Effect.gen(function* () {
        const messages = yield* MessageService
        const {
          people: [ann, ben],
          rooms: [room, other],
        } = yield* groupWith(["ann", "ben"], ["general", "second"])
        const c = room!.conversationId
        const a = yield* uploaded(ann!.id, "a.png")
        const m = yield* send(ann!.id, c, "cap", { content: album(a.id) })
        const edited = yield* messages.edit(ann!.id, m.id, "")
        expect(edited).toMatchObject({ body: "", content: { _tag: "media" } })
        // A plain text message can't be edited down to nothing.
        const text = yield* send(ann!.id, c, "t")
        expect(tagOf(yield* Effect.flip(messages.edit(ann!.id, text.id, "")))).toBe("Invalid")

        // Ben forwards Ann's photo (which he doesn't own) to another room: the copy has the same media.
        const [copy] = yield* messages.forward(ben!.id, [m.id], other!.conversationId, false, "forward-0001")
        expect(copy!.content).toEqual(edited.content)
        expect(copy!.forwardedFrom).toBe(ann!.id)

        // A poll and a to-do list are copied fresh: no votes, no marks.
        const p = yield* send(ann!.id, c, "", { content: poll() })
        yield* messages.vote(ben!.id, p.id, ["a"] as never)
        const [pc] = yield* messages.forward(ben!.id, [p.id], other!.conversationId, true, "forward-0002")
        expect(tally(pc!)).toMatchObject({ voters: 0, closed: false })
        const t = yield* send(ann!.id, c, "", { content: list(true) })
        yield* messages.mark(ann!.id, t.id, "i1" as never, true)
        const [tc] = yield* messages.forward(ben!.id, [t.id], other!.conversationId, true, "forward-0003")
        expect(done(tc!)).toEqual([])

        yield* messages.delete(ann!.id, m.id)
        const gone = (yield* messages.list(ben!.id, c, null, 50)).find((x) => x.id === m.id)
        expect(gone).toMatchObject({ content: null, body: "" })
        // The forwarded copy still has its own content.
        expect((yield* messages.list(ben!.id, other!.conversationId, null, 50))[0]!.content).not.toBeNull()
      }),
    )
  },
)
