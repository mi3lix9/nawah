import { it } from "@effect/vitest"
import { GROUP_EVENT_REF, MAX_PINS, type GroupEvent, type LiveEvent, type MessageId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { botWorld } from "../../test/bots.ts"
import { flush, groupWith, listen, makeAdmin, person, send, TestApp } from "../../test/support.ts"
import { BotService } from "../bots/BotService.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { Conversation } from "../conversations/Conversation.ts"
import { OverwriteService } from "../groups/OverwriteService.ts"
import { RoleService } from "../groups/RoleService.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { asMember } from "../util.ts"
import { MessageService } from "./MessageService.ts"
import { PinService } from "./PinService.ts"
import { ThreadService } from "./ThreadService.ts"

const tag = <A, E>(e: Effect.Effect<A, E>) => Effect.map(Effect.flip(e), (f) => (f as { _tag: string })._tag)
/** The live `MessageUpserted`s of these messages (notices excluded): a shared pin change is told this way, no event of its own. */
const upserts = (e: ReadonlyArray<LiveEvent>, ...ids: ReadonlyArray<string>) =>
  e.flatMap((x) =>
    x._tag === "MessageUpserted" && x.message.kind !== "system" && ids.includes(x.message.id) ? [x.message] : [],
  )
/** What the newest live copy of a message says about its shared pin. */
const lastPinnedAt = (e: ReadonlyArray<LiveEvent>, id: string) => upserts(e, id).at(-1)?.pinnedAt
/** No new event type or Inbox kind: older clients can't decode them. */
const onlyOldEvents = (e: ReadonlyArray<LiveEvent>) =>
  e.every((x) => ["MessageUpserted", "HomeRowUpserted", "InboxCreated", "Read", "ReceiptChanged"].includes(x._tag))

/** The "pinned" notices of a conversation, with the flow each sits in. */
const notices = (conversationId: string) =>
  Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) =>
    sql<{ body: string; threadRootId: string | null }>`
      SELECT body, thread_root_id FROM messages
      WHERE conversation_id = ${conversationId} AND kind = 'system' AND ref = ${GROUP_EVENT_REF} ORDER BY seq`.pipe(
      Effect.map((rows) =>
        rows
          .map((r) => ({ ...(JSON.parse(r.body) as GroupEvent), threadRootId: r.threadRootId }))
          .filter((n) => n.type === "pinned"),
      ),
    ),
  )

const modRole = (owner: string, groupId: string, permissions: ReadonlyArray<"PinMessages" | "ManageMessages">) =>
  Effect.flatMap(Effect.service(RoleService), (roles) =>
    roles.create(owner as never, groupId as never, {
      name: `r${Math.random().toString(36).slice(2, 6)}`,
      color: null,
      permissions,
      mentionable: false,
      hoist: false,
    }),
  )

it.layer(TestApp, { timeout: 120_000 })("PinService", (it) => {
  it.effect("a 1:1 Chat: either person pins for everyone, a notice lands once, unpinning posts nothing", () =>
    Effect.gen(function* () {
      const pins = yield* PinService
      const messages = yield* MessageService
      const conversations = yield* ConversationService
      const ann = yield* person("ann")
      const ben = yield* person("ben")
      const chat = yield* conversations.openInvitedChat(ann.id, ben.id)
      const m = yield* send(ann.id, chat.id, "the plan")
      const annSeen = yield* listen(ann.id)
      const benSeen = yield* listen(ben.id)

      // Ben pins Ann's message.
      const list = yield* pins.pin(ben.id, m.id, true, true, false)
      expect(list).toHaveLength(1)
      expect(list[0]).toMatchObject({ message: { id: m.id, body: "the plan" }, pinnedBy: ben.id, onlyForMe: false })
      // The message itself carries the shared pin, for both.
      expect((yield* messages.list(ann.id, chat.id, null, 10)).find((x) => x.id === m.id)).toMatchObject({
        pinnedBy: ben.id,
      })
      // Ann sees it too, and both were told.
      expect((yield* pins.pinned(ann.id, chat.id, null)).map((p) => p.message.id)).toEqual([m.id])
      yield* flush
      for (const seen of [annSeen, benSeen]) {
        expect(upserts(seen, m.id)).toHaveLength(1)
        expect(upserts(seen, m.id)[0]).toMatchObject({ pinnedBy: ben.id })
        expect(upserts(seen, m.id)[0]!.pinnedAt).not.toBeNull()
      }
      expect(onlyOldEvents(annSeen)).toBe(true)

      // Pinning again does nothing: one notice, no new event.
      yield* pins.pin(ann.id, m.id, true, true, false)
      yield* flush
      expect(yield* notices(chat.id)).toMatchObject([
        { type: "pinned", actor: ben.id, message: m.id, excerpt: "the plan", threadRootId: null },
      ])
      expect(upserts(annSeen, m.id)).toHaveLength(1)

      // Either may unpin; nothing is posted; unpinning what isn't pinned is a no-op.
      expect(yield* pins.pin(ann.id, m.id, false, true, false)).toEqual([])
      expect(yield* pins.pin(ann.id, m.id, false, true, false)).toEqual([])
      yield* flush
      expect(upserts(benSeen, m.id)).toHaveLength(2)
      expect(lastPinnedAt(benSeen, m.id)).toBeNull()
      expect(yield* notices(chat.id)).toHaveLength(1)
    }),
  )

  it.effect("a pin for me only: Chat only, invisible to the other person, no notice, no event for them", () =>
    Effect.gen(function* () {
      const pins = yield* PinService
      const messages = yield* MessageService
      const conversations = yield* ConversationService
      const ann = yield* person("ann")
      const ben = yield* person("ben")
      const chat = yield* conversations.openInvitedChat(ann.id, ben.id)
      const m = yield* send(ben.id, chat.id, "secret note")
      const benSeen = yield* listen(ben.id)
      const annSeen = yield* listen(ann.id)

      const list = yield* pins.pin(ann.id, m.id, true, false, false)
      expect(list).toMatchObject([{ message: { id: m.id }, onlyForMe: true, pinnedBy: ann.id }])
      expect(yield* pins.pinned(ben.id, chat.id, null)).toEqual([])
      yield* flush
      // Nothing live for a personal pin, not even for Ann: her session gets the list back from the RPC.
      expect(upserts(annSeen, m.id)).toHaveLength(0)
      expect(upserts(benSeen, m.id)).toHaveLength(0)
      expect((yield* messages.list(ben.id, chat.id, null, 10)).find((x) => x.id === m.id)).toMatchObject({
        pinnedAt: null,
        pinnedBy: null,
      })
      expect(yield* notices(chat.id)).toEqual([])

      // Ben can't remove Ann's personal pin: his unpin for me finds nothing, and hers stays.
      yield* pins.pin(ben.id, m.id, false, false, false)
      expect(yield* pins.pinned(ann.id, chat.id, null)).toHaveLength(1)
      // Both pin it their own way: Ann's shared pin shows alone, not twice.
      yield* pins.pin(ben.id, m.id, true, true, false)
      expect(yield* pins.pinned(ann.id, chat.id, null)).toMatchObject([{ onlyForMe: false }])
      // Ann takes her personal pin back.
      yield* pins.pin(ann.id, m.id, false, false, false)
      expect(yield* pins.pinned(ann.id, chat.id, null)).toMatchObject([{ onlyForMe: false }])
    }),
  )

  it.effect("a pin for me only is Invalid in a room and in a Bot chat", () =>
    Effect.gen(function* () {
      const pins = yield* PinService
      const w = yield* botWorld()
      const {
        people: [ann],
        rooms: [room],
      } = yield* groupWith(["ann"])
      const r = yield* send(ann!.id, room!.conversationId, "in a room")
      expect(yield* tag(pins.pin(ann!.id, r.id, true, false, false))).toBe("Invalid")
      const b = yield* send(w.owner.id, w.chat.id, "to the bot")
      expect(yield* tag(pins.pin(w.owner.id, b.id, true, false, false))).toBe("Invalid")
    }),
  )

  it.effect("a Bot chat: the person, the Bot and the Bot's owner may pin; a stranger is Forbidden", () =>
    Effect.gen(function* () {
      const pins = yield* PinService
      const bots = yield* BotService
      const w = yield* botWorld()
      const user = yield* person("cy")
      const sql = yield* SqlClient.SqlClient
      yield* sql`UPDATE bots SET chat_access = 'everyone' WHERE id = ${w.bot.id}`
      // Another person's own chat with the Bot: the owner is not a participant of it.
      const theirs = yield* bots.openChat(user.id, w.bot.id)
      const m = yield* send(user.id, theirs.id, "hello bot")
      const stranger = yield* person("eve")

      expect(yield* tag(pins.pin(stranger.id, m.id, true, true, false))).toBe("Forbidden")
      expect(yield* tag(pins.pinned(stranger.id, theirs.id, null))).toBe("Forbidden")
      expect(yield* tag(pins.pinned(w.owner.id, theirs.id, null))).toBe("Forbidden") // participants only to read
      yield* pins.pin(user.id, m.id, true, true, false)
      expect((yield* pins.pinned(asMember(w.bot.id), theirs.id, null)).map((p) => p.message.id)).toEqual([m.id])
      // The Bot itself, and the owner, may unpin.
      yield* pins.pin(w.owner.id, m.id, false, true, false)
      expect(yield* pins.pinned(user.id, theirs.id, null)).toEqual([])
      yield* pins.pin(asMember(w.bot.id), m.id, true, true, false)
      expect(yield* pins.pinned(user.id, theirs.id, null)).toHaveLength(1)
      yield* pins.pin(user.id, m.id, false, true, false)
      // The notice sits in this chat, written by whoever pinned.
      expect((yield* notices(theirs.id)).map((n) => n.actor)).toEqual([user.id, w.bot.id])
    }),
  )

  it.effect("a room: PinMessages decides, by role, by overwrite, and for the owner and admins", () =>
    Effect.gen(function* () {
      const pins = yield* PinService
      const roles = yield* RoleService
      const overwrites = yield* OverwriteService
      const {
        people: [ann, ben, cat, dan],
        group,
        rooms: [room],
      } = yield* groupWith(["ann", "ben", "cat", "dan"])
      const c = room!.conversationId
      const m = yield* send(ben!.id, c, "pin me")

      // @everyone does not hold it: Ben can't pin his own message, Dan can't either.
      expect(yield* tag(pins.pin(ben!.id, m.id, true, true, false))).toBe("Forbidden")
      expect(yield* tag(pins.pin(dan!.id, m.id, true, true, false))).toBe("Forbidden")
      // The owner may.
      expect(yield* pins.pin(ann!.id, m.id, true, true, false)).toHaveLength(1)
      yield* pins.pin(ann!.id, m.id, false, true, false)

      // By role: Ben holds it, Cat holds only ManageMessages-less Mods.
      const role = yield* modRole(ann!.id, group.id, ["PinMessages"])
      yield* roles.assign(ann!.id, group.id, ben!.id, role.id, true)
      expect(yield* pins.pin(ben!.id, m.id, true, true, false)).toHaveLength(1)
      // Only someone who may pin removes a pin.
      expect(yield* tag(pins.pin(cat!.id, m.id, false, true, false))).toBe("Forbidden")
      yield* roles.assign(ann!.id, group.id, ben!.id, role.id, false)
      expect(yield* tag(pins.pin(ben!.id, m.id, false, true, false))).toBe("Forbidden")

      // By overwrite: allowed in this room for Cat alone.
      yield* overwrites.set(
        ann!.id,
        { kind: "room", id: room!.id },
        { kind: "member", id: cat!.id },
        ["PinMessages"],
        [],
      )
      expect(yield* pins.pin(cat!.id, m.id, false, true, false)).toEqual([])
      expect(yield* pins.pin(cat!.id, m.id, true, true, false)).toHaveLength(1)
      // ...and denied again for a role that holds it.
      yield* roles.assign(ann!.id, group.id, cat!.id, role.id, true)
      yield* overwrites.set(
        ann!.id,
        { kind: "room", id: room!.id },
        { kind: "member", id: cat!.id },
        [],
        ["PinMessages"],
      )
      expect(yield* tag(pins.pin(cat!.id, m.id, false, true, false))).toBe("Forbidden")
      // Anyone in the room reads the list.
      expect(yield* pins.pinned(dan!.id, c, null)).toHaveLength(1)
    }),
  )

  it.effect("an admin holds PinMessages through Administrator", () =>
    Effect.gen(function* () {
      const pins = yield* PinService
      const {
        people: [, ben],
        group,
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      yield* makeAdmin(group.id, ben!.id)
      const m = yield* send(ben!.id, room!.conversationId, "admin pin")
      expect(yield* pins.pin(ben!.id, m.id, true, true, false)).toHaveLength(1)
    }),
  )

  it.effect("what can't be pinned is Invalid: deleted, notices, streaming, steps, approvals, pages, requests", () =>
    Effect.gen(function* () {
      const pins = yield* PinService
      const messages = yield* MessageService
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann],
        rooms: [room],
      } = yield* groupWith(["ann"])
      const c = room!.conversationId
      const ok = yield* send(ann!.id, c, "fine")
      const gone = yield* send(ann!.id, c, "to delete")
      yield* messages.delete(ann!.id, gone.id)
      expect(yield* tag(pins.pin(ann!.id, gone.id, true, true, false))).toBe("Invalid")
      for (const kind of ["approval", "bot-step", "bot-html", "system", "bot-request"]) {
        yield* sql`UPDATE messages SET kind = ${kind} WHERE id = ${ok.id}`
        expect(yield* tag(pins.pin(ann!.id, ok.id, true, true, false))).toBe("Invalid")
      }
      yield* sql`UPDATE messages SET kind = 'bot-reply', streaming = true WHERE id = ${ok.id}`
      expect(yield* tag(pins.pin(ann!.id, ok.id, true, true, false))).toBe("Invalid")
      yield* sql`UPDATE messages SET streaming = false WHERE id = ${ok.id}`
      expect(yield* pins.pin(ann!.id, ok.id, true, true, false)).toHaveLength(1)
      expect(yield* tag(pins.pin(ann!.id, "m_missing" as MessageId, true, true, false))).toBe("NotFound")
    }),
  )

  it.effect("each flow has its own pins, and a thread's notice goes in the thread", () =>
    Effect.gen(function* () {
      const pins = yield* PinService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const c = room!.conversationId
      const root = yield* send(ann!.id, c, "root")
      const reply = yield* send(ben!.id, c, "in the thread", { threadRootId: root.id })
      const main = yield* send(ann!.id, c, "in main")
      const seen = yield* listen(ben!.id)

      yield* pins.pin(ann!.id, root.id, true, true, false) // a thread root is in the main flow
      yield* pins.pin(ann!.id, reply.id, true, true, false)
      yield* pins.pin(ann!.id, main.id, true, true, false)
      expect((yield* pins.pinned(ben!.id, c, null)).map((p) => p.message.body)).toEqual(["in main", "root"])
      expect((yield* pins.pinned(ben!.id, c, root.id)).map((p) => p.message.body)).toEqual(["in the thread"])
      expect((yield* notices(c)).map((n) => [n.message, n.threadRootId])).toEqual([
        [root.id, null],
        [reply.id, root.id],
        [main.id, null],
      ])
      yield* flush
      for (const id of [root.id, reply.id, main.id]) expect(lastPinnedAt(seen, id)).not.toBeNull()
      expect(onlyOldEvents(seen)).toBe(true)
      // The thread's reply count is untouched by its notice.
      const sql = yield* SqlClient.SqlClient
      const [r] = yield* sql<{ replyCount: number }>`SELECT reply_count FROM messages WHERE id = ${root.id}`
      expect(r!.replyCount).toBe(1)
    }),
  )

  it.effect("the limit: MAX_PINS shared per flow, and MAX_PINS of my own; one more is Invalid", () =>
    Effect.gen(function* () {
      const pins = yield* PinService
      const conversations = yield* ConversationService
      const sql = yield* SqlClient.SqlClient
      const ann = yield* person("ann")
      const ben = yield* person("ben")
      const chat = yield* conversations.openInvitedChat(ann.id, ben.id)
      // 101 messages written straight in (sending them would hit the rate limit); the first 100 are pinned.
      const t = 1_000
      const ids = Array.from({ length: MAX_PINS + 1 }, (_, i) => `m_pin_${i.toString().padStart(3, "0")}`)
      for (const [i, id] of ids.entries()) {
        yield* sql`UPDATE conversations SET last_seq = last_seq + 1 WHERE id = ${chat.id}`
        yield* sql`INSERT INTO messages (id, conversation_id, seq, author_id, kind, body, created_at)
                   SELECT ${id}, ${chat.id}, last_seq, ${ann.id}, 'text', ${`m${i}`}, ${t + i} FROM conversations WHERE id = ${chat.id}`
      }
      const first = { id: ids[0]! as MessageId }
      const more = ids.slice(1).map((id) => ({ id: id as MessageId }))
      for (const id of ids.slice(0, MAX_PINS))
        yield* sql`INSERT INTO message_pins (message_id, conversation_id, thread_root_id, member_id, pinned_by, pinned_at)
                   VALUES (${id}, ${chat.id}, NULL, NULL, ${ann.id}, 1)`
      const over = more[MAX_PINS - 1]!
      expect(yield* tag(pins.pin(ann.id, over.id, true, true, false))).toBe("Invalid")
      // Re-pinning one already there is a no-op, not an error; my own pins count apart.
      expect(yield* pins.pin(ann.id, first.id, true, true, false)).toHaveLength(MAX_PINS)
      expect(yield* pins.pin(ann.id, over.id, true, false, false)).toHaveLength(MAX_PINS + 1)
      yield* sql`INSERT INTO message_pins (message_id, conversation_id, thread_root_id, member_id, pinned_by, pinned_at)
                 SELECT id, conversation_id, NULL, ${ann.id}, ${ann.id}, 2 FROM messages
                 WHERE conversation_id = ${chat.id} AND id <> ${over.id} AND kind = 'text' LIMIT ${MAX_PINS - 1}`
      const other = yield* send(ann.id, chat.id, "one too many of mine")
      expect(yield* tag(pins.pin(ann.id, other.id, true, false, false))).toBe("Invalid")
    }),
  )

  it.effect(
    "notify in a room: one 'pin' Inbox item for each other member who can view it, not the pinner or Bots",
    () =>
      Effect.gen(function* () {
        const pins = yield* PinService
        const inbox = yield* InboxService
        const overwrites = yield* OverwriteService
        const {
          people: [ann, ben, cat, dan],
          rooms: [room],
        } = yield* groupWith(["ann", "ben", "cat", "dan"])
        const c = room!.conversationId
        // Dan can't view the room any more.
        yield* overwrites.set(
          ann!.id,
          { kind: "room", id: room!.id },
          { kind: "member", id: dan!.id },
          [],
          ["ViewRoom"],
        )
        const m = yield* send(ben!.id, c, "release at noon")
        const seen = yield* listen(cat!.id)

        yield* pins.pin(ann!.id, m.id, true, true, true)
        for (const [who, n] of [
          [ben, 1],
          [cat, 1],
          [ann, 0],
          [dan, 0],
        ] as const)
          expect(yield* inbox.list(who!.id, null, 20)).toHaveLength(n)
        expect((yield* inbox.list(cat!.id, null, 20))[0]).toMatchObject({
          // Older clients decode it as a mention.
          kind: "mention",
          pin: true,
          messageId: m.id,
          actorId: ann!.id,
          conversationId: c,
          preview: "release at noon",
        })
        yield* flush
        expect(seen.filter((e) => e._tag === "InboxCreated")).toHaveLength(1)

        // Without notify, or a repeat, nothing more.
        const m2 = yield* send(ben!.id, c, "quiet pin")
        yield* pins.pin(ann!.id, m2.id, true, true, false)
        yield* pins.pin(ann!.id, m.id, true, true, true)
        expect(yield* inbox.list(cat!.id, null, 20)).toHaveLength(1)
      }),
  )

  it.effect("notify is ignored outside rooms", () =>
    Effect.gen(function* () {
      const pins = yield* PinService
      const inbox = yield* InboxService
      const conversations = yield* ConversationService
      const ann = yield* person("ann")
      const ben = yield* person("ben")
      const chat = yield* conversations.openInvitedChat(ann.id, ben.id)
      const m = yield* send(ann.id, chat.id, "hi")
      yield* pins.pin(ann.id, m.id, true, true, true)
      expect(yield* inbox.list(ben.id, null, 20)).toHaveLength(0)
    }),
  )

  it.effect("deleting a pinned message, or its thread, unpins it and tells the flow", () =>
    Effect.gen(function* () {
      const pins = yield* PinService
      const messages = yield* MessageService
      const threads = yield* ThreadService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const c = room!.conversationId
      const a = yield* send(ann!.id, c, "pinned, then deleted")
      const root = yield* send(ann!.id, c, "thread root")
      const reply = yield* send(ben!.id, c, "pinned reply", { threadRootId: root.id })
      yield* pins.pin(ann!.id, a.id, true, true, false)
      yield* pins.pin(ann!.id, reply.id, true, true, false)
      const seen = yield* listen(ben!.id)

      yield* messages.delete(ann!.id, a.id)
      expect(yield* pins.pinned(ben!.id, c, null)).toEqual([])
      yield* flush
      // The delete publish carries no pinnedAt.
      expect(upserts(seen, a.id).at(-1)).toMatchObject({
        deletedAt: expect.any(Number),
        pinnedAt: null,
        pinnedBy: null,
      })

      // Deleting the thread removes its replies, and their pins with them.
      yield* threads.delete(ann!.id, root.id)
      expect(yield* pins.pinned(ben!.id, c, root.id)).toEqual([])
      yield* flush
      const sql = yield* SqlClient.SqlClient
      expect(yield* sql`SELECT 1 FROM message_pins WHERE conversation_id = ${c}`).toHaveLength(0)
    }),
  )

  it.effect("unpinAll removes the shared pins I may remove plus mine, and skips the rest without an error", () =>
    Effect.gen(function* () {
      const pins = yield* PinService
      const conversations = yield* ConversationService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const c = room!.conversationId
      const a = yield* send(ann!.id, c, "one")
      const b = yield* send(ann!.id, c, "two")
      yield* pins.pin(ann!.id, a.id, true, true, false)
      yield* pins.pin(ann!.id, b.id, true, true, false)

      // Ben has no right: nothing happens, and no error.
      yield* pins.unpinAll(ben!.id, c, null)
      expect(yield* pins.pinned(ben!.id, c, null)).toHaveLength(2)

      const seen = yield* listen(ben!.id)
      yield* pins.unpinAll(ann!.id, c, null)
      expect(yield* pins.pinned(ben!.id, c, null)).toEqual([])
      yield* flush
      expect(lastPinnedAt(seen, a.id)).toBeNull()
      expect(lastPinnedAt(seen, b.id)).toBeNull()
      const told = seen.length
      yield* pins.unpinAll(ann!.id, c, null)
      yield* flush
      expect(seen).toHaveLength(told) // nothing left, nothing told

      // In a Chat, my own pins go too, the other person's stay.
      const cy = yield* person("cy")
      const chat = yield* conversations.openInvitedChat(ann!.id, cy.id)
      const x = yield* send(ann!.id, chat.id, "x")
      const y = yield* send(ann!.id, chat.id, "y")
      yield* pins.pin(ann!.id, x.id, true, false, false)
      yield* pins.pin(cy.id, y.id, true, false, false)
      yield* pins.unpinAll(ann!.id, chat.id, null)
      expect(yield* pins.pinned(ann!.id, chat.id, null)).toEqual([])
      expect(yield* pins.pinned(cy.id, chat.id, null)).toHaveLength(1)
    }),
  )

  it.effect("pinned is for participants only", () =>
    Effect.gen(function* () {
      const pins = yield* PinService
      const {
        rooms: [room],
      } = yield* groupWith(["ann"])
      const out = yield* person("out")
      expect(yield* tag(pins.pinned(out.id, room!.conversationId, null))).toBe("Forbidden")
      expect(yield* tag(pins.unpinAll(out.id, room!.conversationId, null))).toBe("Forbidden")
      expect(yield* tag(pins.pinned(out.id, "c_missing" as never, null))).toBe("NotFound")
    }),
  )

  it.effect("through the Conversation entity nothing else changes: a pinned message still edits and replies", () =>
    Effect.gen(function* () {
      const pins = yield* PinService
      const client = yield* Conversation.client
      const {
        people: [ann],
        rooms: [room],
      } = yield* groupWith(["ann"])
      const c = room!.conversationId
      const m = yield* send(ann!.id, c, "before")
      yield* pins.pin(ann!.id, m.id, true, true, false)
      yield* client(c).Edit({ actor: ann!.id, messageId: m.id, body: "after" })
      expect((yield* pins.pinned(ann!.id, c, null))[0]!.message.body).toBe("after")
    }),
  )
})
