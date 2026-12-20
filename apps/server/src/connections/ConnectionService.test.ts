import { it } from "@effect/vitest"
import { MAX_CONNECTIONS_PER_GROUP, type ConnectionId, type MemberId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { connect, connectionsApp } from "../../test/connections.ts"
import { flush, groupWith, listen, makeAdmin, send } from "../../test/support.ts"
import { GroupService } from "../groups/GroupService.ts"
import { ConnectionService } from "./ConnectionService.ts"
import { OutsideInbox } from "./OutsideInbox.ts"

const app = connectionsApp()

it.layer(app.layer, { timeout: 120_000 })("ConnectionService", (it) => {
  it.effect("ManageGroup saves and deletes; only admins get the address; every member hears about it", () =>
    Effect.gen(function* () {
      const connections = yield* ConnectionService
      const {
        people: [ann, ben, cy],
        group,
        rooms: [room],
      } = yield* groupWith(["ann", "ben", "cy"])
      yield* makeAdmin(group.id, cy!.id)
      const benSees = yield* listen(ben!.id)
      const cySees = yield* listen(cy!.id)

      // A member without ManageGroup can't make one.
      const refused = yield* connect(ben!.id, group.id, room!.id, "webhook").pipe(Effect.flip)
      expect(refused._tag).toBe("Forbidden")

      const made = yield* connect(ann!.id, group.id, room!.id, "webhook", { name: "Orders" })
      expect(made).toMatchObject({ kind: "webhook", name: "Orders", enabled: true, lastError: null })
      expect(made.address).toMatch(new RegExp(`/api/hooks/connections/${made.id}/[A-Za-z0-9_-]{20,}$`))
      yield* flush
      const upserted = (seen: typeof benSees) =>
        seen.flatMap((e) => (e._tag === "ConnectionUpserted" ? [e.connection] : []))
      expect(upserted(benSees).map((c) => c.address)).toEqual([null])
      expect(upserted(cySees).map((c) => c.address)).toEqual([made.address])

      expect((yield* connections.list(ben!.id, group.id)).map((c) => [c.name, c.address])).toEqual([["Orders", null]])
      expect((yield* connections.list(cy!.id, group.id))[0]!.address).toBe(made.address)

      // Its kind is fixed; the rest changes.
      const kindChange = yield* connections
        .save(ann!.id, group.id, made.id, { kind: "email", name: "x", roomId: room!.id, enabled: true })
        .pipe(Effect.flip)
      expect(kindChange._tag).toBe("Invalid")
      const renamed = yield* connections.save(cy!.id, group.id, made.id, {
        kind: "webhook",
        name: "Orders 2",
        roomId: room!.id,
        enabled: false,
      })
      expect(renamed).toMatchObject({ id: made.id, name: "Orders 2", enabled: false, address: made.address })

      expect((yield* connections.delete(ben!.id, made.id).pipe(Effect.flip))._tag).toBe("Forbidden")
      yield* connections.delete(ann!.id, made.id)
      yield* flush
      expect(benSees.some((e) => e._tag === "ConnectionRemoved" && e.id === made.id)).toBe(true)
      expect(yield* connections.list(ann!.id, group.id)).toEqual([])

      // A stranger to the Group sees nothing.
      const { owner: stranger } = yield* groupWith(["zed"])
      expect((yield* connections.list(stranger.id, group.id).pipe(Effect.flip))._tag).toBe("Forbidden")
    }),
  )

  it.effect("the secret is never returned; email needs a From address; a room of another Group is NotFound", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const {
        owner,
        group,
        rooms: [room],
      } = yield* groupWith(["ann"])
      const other = yield* groupWith(["bo"])
      const tg = yield* connect(owner.id, group.id, room!.id, "telegram", { secret: "999:SECRET" })
      expect(JSON.stringify(tg)).not.toContain("SECRET")
      expect(tg.address).toBe("@acme_bot")
      const [stored] = yield* sql<{ secret: string }>`SELECT secret FROM connections WHERE id = ${tg.id}`
      expect(stored!.secret).toBe("999:SECRET")
      // The token was checked with Telegram's getMe before it was kept.
      expect(app.outside.calls.some((r) => r.url.endsWith("/bot999:SECRET/getMe"))).toBe(true)

      const noFrom = yield* connect(owner.id, group.id, room!.id, "email", { fromAddress: "" }).pipe(Effect.flip)
      expect(noFrom).toMatchObject({ _tag: "Invalid" })
      const wrongRoom = yield* connect(owner.id, group.id, other.rooms[0]!.id, "webhook").pipe(Effect.flip)
      expect(wrongRoom._tag).toBe("NotFound")
      const tokenOnWebhook = yield* connect(owner.id, group.id, room!.id, "webhook", { secret: "x" }).pipe(Effect.flip)
      expect(tokenOnWebhook._tag).toBe("Invalid")

      // A bad token: Telegram's refusal, in words, and nothing stored.
      app.outside.fail = "the service answered 401"
      const bad = yield* connect(owner.id, group.id, room!.id, "telegram", { secret: "1:bad" }).pipe(Effect.flip)
      app.outside.fail = null
      expect(bad).toMatchObject({ _tag: "Invalid", message: expect.stringContaining("Telegram") })
      expect((yield* (yield* ConnectionService).list(owner.id, group.id)).length).toBe(1)
    }),
  )

  it.effect(`a Group has at most ${MAX_CONNECTIONS_PER_GROUP} Connections`, () =>
    Effect.gen(function* () {
      const {
        owner,
        group,
        rooms: [room],
      } = yield* groupWith(["ann"])
      for (let i = 0; i < MAX_CONNECTIONS_PER_GROUP; i++) yield* connect(owner.id, group.id, room!.id, "webhook")
      const over = yield* connect(owner.id, group.id, room!.id, "webhook").pipe(Effect.flip)
      expect(over._tag).toBe("Invalid")
    }),
  )

  it.effect("contacts: members of the room see who wrote in; others don't", () =>
    Effect.gen(function* () {
      const connections = yield* ConnectionService
      const inbox = yield* OutsideInbox
      const {
        people: [ann, ben],
        group,
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const c = yield* connect(ann!.id, group.id, room!.id, "webhook")
      yield* inbox.receive(c.id, {
        externalId: "cust-1",
        address: "cust-1",
        name: "Omar",
        text: "Where is my order?",
        threadKey: "thread:cust-1",
      })
      const seen = yield* connections.contacts(ben!.id, room!.id)
      expect(seen).toEqual([
        expect.objectContaining({ connectionId: c.id, kind: "webhook", name: "Omar", address: "cust-1" }),
      ])
      expect(seen[0]!.id.startsWith("x_")).toBe(true)
      const { owner: stranger } = yield* groupWith(["zed"])
      expect((yield* connections.contacts(stranger.id, room!.id).pipe(Effect.flip))._tag).toBe("Forbidden")
    }),
  )

  it.effect("setOwner: a member or Bot of the conversation, or nobody; only on a Thread's first message", () =>
    Effect.gen(function* () {
      const connections = yield* ConnectionService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const cid = room!.conversationId
      const root = yield* send(ann!.id, cid, "a thread")
      const reply = yield* send(ben!.id, cid, "a reply", { threadRootId: root.id })

      // A members' Thread: a plain member can't hand it to anyone, themselves included; the Group's owner (an admin) can.
      expect(
        (yield* connections.setOwner(ben!.id, cid, root.id, ben!.id as unknown as MemberId).pipe(Effect.flip))._tag,
      ).toBe("Forbidden")
      const owned = yield* connections.setOwner(ann!.id, cid, root.id, ben!.id as unknown as MemberId)
      expect(owned).toMatchObject({ id: root.id, threadOwner: ben!.id })
      // Its owner may let it go; then ben can't take it back.
      expect((yield* connections.setOwner(ben!.id, cid, root.id, null)).threadOwner).toBeNull()
      expect(
        (yield* connections.setOwner(ben!.id, cid, root.id, ben!.id as unknown as MemberId).pipe(Effect.flip))._tag,
      ).toBe("Forbidden")
      expect((yield* connections.setOwner(ann!.id, cid, reply.id, null).pipe(Effect.flip))._tag).toBe("Invalid")
      expect((yield* connections.setOwner(ann!.id, cid, root.id, "x_nobody" as MemberId).pipe(Effect.flip))._tag).toBe(
        "Invalid",
      )
      const { owner: stranger } = yield* groupWith(["zed"])
      expect(
        (yield* connections.setOwner(ann!.id, cid, root.id, stranger.id as unknown as MemberId).pipe(Effect.flip))._tag,
      ).toBe("Invalid")
      expect((yield* connections.setOwner(stranger.id, cid, root.id, null).pipe(Effect.flip))._tag).toBe("Forbidden")
      expect((yield* connections.setOwner(ann!.id, cid, root.id, null)).threadOwner).toBeNull()
    }),
  )

  it.effect("deleting a room removes its Connections", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const connections = yield* ConnectionService
      const { owner, group } = yield* groupWith(["ann"])
      const extra = yield* groups.createRoom(owner.id, group.id, "support", null, null, null)
      const c = yield* connect(owner.id, group.id, extra.id, "webhook")
      yield* groups.deleteRoom(owner.id, extra.id)
      expect(yield* connections.row(c.id as ConnectionId)).toBeNull()
    }),
  )
})
