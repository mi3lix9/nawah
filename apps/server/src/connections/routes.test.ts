import { BunHttpServer } from "@effect/platform-bun"
import { it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { botWorld, until, waitFor } from "../../test/bots.ts"
import { connect, fakeOutside } from "../../test/connections.ts"
import { groupWith, makeTestApp, send } from "../../test/support.ts"
import { GroupService } from "../groups/GroupService.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { ConnectionService } from "./ConnectionService.ts"
import { ConnectionRoutes } from "./routes.ts"
import { MAX_HOOK_BODY } from "./http.ts"
import { WEB_CHAT_LIMIT } from "./webChat.ts"

const app = { layer: makeTestApp(PhotoStore.layerMemory, { outsideHttp: fakeOutside().layer, consent: "asked" }) }
const Server = HttpRouter.serve(ConnectionRoutes).pipe(
  Layer.provideMerge(BunHttpServer.layer({ port: 0 })),
  Layer.provideMerge(app.layer),
)

const baseUrl = Effect.map(Effect.service(HttpServer.HttpServer), (s) =>
  HttpServer.formatAddress(s.address).replace(/\/$/, ""),
)

const call = (path: string, init?: RequestInit) =>
  Effect.flatMap(baseUrl, (base) =>
    Effect.promise(async () => {
      const res = await fetch(base + path, init)
      const text = await res.text()
      let json: any = null
      try {
        json = JSON.parse(text)
      } catch {}
      return { status: res.status, json, text, headers: res.headers }
    }),
  )

const post = (path: string, body: unknown, contentType = "application/json") =>
  call(path, { method: "POST", headers: { "content-type": contentType }, body: JSON.stringify(body) })

/** The path of an inbound address. */
const pathOf = (address: string) => new URL(address).pathname

it.layer(Server, { timeout: 120_000 })("Connection routes", (it) => {
  it.effect("webhook: a POST lands as the contact's message; replies come back by time; a wrong key is 404", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann],
        group,
        rooms: [room],
      } = yield* groupWith(["ann"])
      const c = yield* connect(ann!.id, group.id, room!.id, "webhook")
      const hook = pathOf(c.address!)

      const wrong = yield* post(hook.replace(/[^/]+$/, "x".repeat(43)), { from: "u1", text: "hi" })
      expect(wrong.status).toBe(404)
      const bad = yield* post(hook, { text: "no from" })
      expect(bad.status).toBe(400)

      const first = yield* post(hook, { from: "u1", name: "Omar", text: "Order late", thread: "T-9", id: "e1" })
      expect(first.status).toBe(202)
      expect(first.json.contactId).toMatch(/^x_/)
      const again = yield* post(hook, { from: "u1", text: "Order late", thread: "T-9", id: "e1" })
      expect(again.json.messageId).toBe(first.json.messageId)

      const none = yield* call(`${hook}/replies`)
      expect(none.json).toEqual({ replies: [] })
      const reply = yield* send(ann!.id, room!.conversationId, "Shipped today", { threadRootId: first.json.threadId })
      yield* waitFor(
        sql<{ via: string | null }>`SELECT via FROM messages WHERE id = ${reply.id}`,
        (r) => r[0]?.via === "webhook",
      )
      const got = yield* call(`${hook}/replies`)
      expect(got.json.replies).toEqual([
        expect.objectContaining({ id: reply.id, to: "u1", thread: "T-9", text: "Shipped today" }),
      ])
      // `since` is inclusive: a reply in the same millisecond as the last one seen is never lost; ids dedupe it.
      const later = yield* call(`${hook}/replies?since=${got.json.replies[0].sentAt}`)
      expect(later.json.replies.map((r: { id: string }) => r.id)).toEqual([reply.id])
      const after = yield* call(`${hook}/replies?since=${got.json.replies[0].sentAt + 1}`)
      expect(after.json.replies).toEqual([])
      // Another kind's endpoint doesn't take a webhook's key.
      expect((yield* post(`${hook}/email`, { from: "a@b.co", text: "x" })).status).toBe(404)
      // The key is checked before the body is read: a wrong key with a huge body is 404, not 400.
      const huge = yield* call(hook.replace(/[^/]+$/, "x".repeat(43)), {
        method: "POST",
        body: "x".repeat(MAX_HOOK_BODY + 10),
      })
      expect(huge.status).toBe(404)
      expect((yield* call(hook, { method: "POST", body: "x".repeat(MAX_HOOK_BODY + 10) })).status).toBe(400)

      // A new key: the old address stops working, the new one takes messages.
      const rotated = yield* (yield* ConnectionService).rotateKey(ann!.id, c.id)
      expect(rotated.address).not.toBe(c.address)
      expect((yield* post(hook, { from: "u1", text: "old key" })).status).toBe(404)
      expect((yield* post(pathOf(rotated.address!), { from: "u1", text: "new key" })).status).toBe(202)
    }),
  )

  it.effect("email: a provider's parsed email lands, threaded by its subject", () =>
    Effect.gen(function* () {
      const groups = yield* GroupService
      const { owner, group } = yield* groupWith(["ann"])
      const room = yield* groups.createRoom(owner.id, group.id, "inbox", null, null, null, null, "forum")
      const c = yield* connect(owner.id, group.id, room.id, "email")
      const hook = pathOf(c.address!)
      expect(hook.endsWith("/email")).toBe(true)
      const one = yield* post(hook, {
        from: "Omar <omar@x.test>",
        subject: "Help",
        text: "hello",
        messageId: "<m1@x.test>",
      })
      expect(one.status).toBe(202)
      const two = yield* post(hook, {
        from: "omar@x.test",
        subject: "Re: Help",
        text: "anyone?",
        inReplyTo: "<m1@x.test>",
      })
      expect(two.json.threadId).toBe(one.json.threadId)
      expect((yield* post(hook, { from: "omar@x.test" })).status).toBe(400)
      // A From that isn't one plain address never becomes a contact (or a reply's `to`).
      for (const from of ["a@x.test, b@y.test", "omar@x.test\r\nBcc: c@z.test", "nobody"])
        expect((yield* post(hook, { from, subject: "Help", text: "hello" })).status).toBe(400)
    }),
  )

  it.effect("web chat: a visitor gets a token, sees the team's replies, and is rate-limited by IP", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const {
        people: [ann],
        group,
        rooms: [room],
      } = yield* groupWith(["ann"])
      const c = yield* connect(ann!.id, group.id, room!.id, "web-chat", { name: "Acme help" })
      expect(c.address).toMatch(new RegExp(`/api/chat/${c.id}/widget\\.js$`))
      const widget = yield* call(`/api/chat/${c.id}/widget.js`)
      expect(widget.status).toBe(200)
      expect(widget.headers.get("content-type")).toContain("javascript")
      expect(widget.text).toContain(JSON.stringify(c.id))
      expect(widget.text).toContain('"Acme help"')

      // text/plain, as the widget sends it (no CORS preflight).
      const first = yield* post(`/api/chat/${c.id}/messages`, { text: "Do you ship to Riyadh?" }, "text/plain")
      expect(first.status).toBe(200)
      expect(first.headers.get("access-control-allow-origin")).toBe("*")
      const visitor: string = first.json.visitor
      expect(visitor.length).toBeGreaterThan(20)
      const root = first.json.message.id

      const reply = yield* send(ann!.id, room!.conversationId, "Yes, in 2 days", { threadRootId: root })
      yield* waitFor(
        sql<{ via: string | null }>`SELECT via FROM messages WHERE id = ${reply.id}`,
        (r) => r[0]?.via === "web-chat",
      )
      const chat = yield* call(`/api/chat/${c.id}/messages?visitor=${visitor}`)
      expect(chat.json.messages.map((m: { from: string; text: string }) => [m.from, m.text])).toEqual([
        ["visitor", "Do you ship to Riyadh?"],
        ["team", "Yes, in 2 days"],
      ])
      // `since` is inclusive: what came in that very millisecond comes again (the widget dedupes by id), so a
      // reply delivered in the same millisecond as the last one seen is never lost. (The test clock stands still.)
      const lastAt = chat.json.messages.at(-1).at
      const again = yield* call(`/api/chat/${c.id}/messages?visitor=${visitor}&since=${lastAt}`)
      expect(again.json.messages.map((m: { id: string }) => m.id)).toContain(reply.id)
      expect((yield* call(`/api/chat/${c.id}/messages?visitor=${visitor}&since=${lastAt + 1}`)).json.messages).toEqual(
        [],
      )
      // Another visitor sees only their own chat.
      const other = yield* post(`/api/chat/${c.id}/messages`, { text: "hello" })
      const theirs = yield* call(`/api/chat/${c.id}/messages?visitor=${other.json.visitor}`)
      expect(theirs.json.messages.map((m: { text: string }) => m.text)).toEqual(["hello"])
      // A guessed or made-up token is unknown: it reads nothing and can't write.
      const guessed = yield* call(`/api/chat/${c.id}/messages?visitor=${"a".repeat(43)}`)
      expect(guessed.status).toBe(401)
      expect(guessed.json.messages).toBeUndefined()
      const forged = yield* post(`/api/chat/${c.id}/messages`, { text: "hi", visitor: `${"a".repeat(43)}.sig` })
      expect(forged.status).toBe(401)
      // A token is this chat's own: another web chat doesn't take it.
      const c2 = yield* connect(ann!.id, group.id, room!.id, "web-chat", { name: "Other" })
      expect((yield* call(`/api/chat/${c2.id}/messages?visitor=${visitor}`)).status).toBe(401)

      // Same IP (three posts so far, the forged one counted): the window is full after WEB_CHAT_LIMIT messages.
      let last = 0
      for (let i = 4; i <= WEB_CHAT_LIMIT.messages; i++)
        last = (yield* post(`/api/chat/${c.id}/messages`, { text: `msg ${i}`, visitor })).status
      expect(last).toBe(200)
      const limited = yield* post(`/api/chat/${c.id}/messages`, { text: "one too many", visitor })
      expect(limited.status).toBe(429)
      expect(limited.headers.get("retry-after")).toBe("60")
      // Without trustProxy, a made-up x-forwarded-for doesn't buy a fresh window.
      const spoofed = yield* call(`/api/chat/${c.id}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.7" },
        body: JSON.stringify({ text: "from elsewhere", visitor }),
      })
      expect(spoofed.status).toBe(429)

      // A disabled chat is gone for visitors.
      yield* (yield* ConnectionService).save(ann!.id, group.id, c.id, {
        kind: "web-chat",
        name: c.name,
        roomId: room!.id,
        enabled: false,
      })
      expect((yield* call(`/api/chat/${c.id}/widget.js`)).status).toBe(404)
    }),
  )
})

const proxied = {
  layer: makeTestApp(PhotoStore.layerMemory, {
    outsideHttp: fakeOutside().layer,
    inbound: { trustProxy: true },
    consent: "asked",
  }),
}
const ProxiedServer = HttpRouter.serve(ConnectionRoutes).pipe(
  Layer.provideMerge(BunHttpServer.layer({ port: 0 })),
  Layer.provideMerge(proxied.layer),
)

it.layer(ProxiedServer, { timeout: 120_000 })("Connection routes behind a trusted proxy", (it) => {
  it.effect("web chat: no Bot reads a visitor who hasn't allowed its AI company; a yes and a no both count", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const w = yield* botWorld("mention-or-reply")
      const groups = yield* GroupService
      const { group, room } = yield* groups.create(w.owner.id, "Desk", "help", [])
      yield* groups.addBot(w.owner.id, group.id, w.bot.id)
      const c = yield* connect(w.owner.id, group.id, room.id, "web-chat")
      const path = `/api/chat/${c.id}/messages`
      const company = `owner:${w.owner.id}`
      expect((yield* call(`/api/chat/${c.id}/bots`)).json).toEqual({
        bots: [{ name: "Pony", owner: "ann", company, companyName: null }],
      })

      // An older box doesn't ask: people read it, the Bot doesn't, and only the members are told.
      const first = yield* post(path, { text: "SECRET hello" }, "text/plain")
      expect(first.status).toBe(200)
      const visitor: string = first.json.visitor
      yield* post(path, { text: "SECRET no", visitor, allow: [] })
      const notices = yield* waitFor(
        sql<{ visibility: string }>`
          SELECT visibility FROM messages WHERE conversation_id = ${room.conversationId} AND ref LIKE 'bot-consent:x%'`,
        (r) => r.length > 0,
      )
      expect(notices).toEqual([{ visibility: "internal" }])
      expect((yield* call(`${path}?visitor=${visitor}`)).json.messages).toHaveLength(2)
      expect(w.fake.starts()).toEqual([])

      yield* post(path, { text: "now you may", visitor, allow: [company] })
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      expect(w.fake.starts()[0]!.text).toContain("now you may")
    }),
  )
  it.effect("trustProxy: the web chat limit is per forwarded client IP", () =>
    Effect.gen(function* () {
      const {
        people: [ann],
        group,
        rooms: [room],
      } = yield* groupWith(["ann"])
      const c = yield* connect(ann!.id, group.id, room!.id, "web-chat")
      const from = (ip: string, text: string) =>
        call(`/api/chat/${c.id}/messages`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": `${ip}, 10.0.0.1` },
          body: JSON.stringify({ text }),
        })
      for (let i = 0; i < WEB_CHAT_LIMIT.messages; i++) expect((yield* from("198.51.100.1", `m${i}`)).status).toBe(200)
      expect((yield* from("198.51.100.1", "too many")).status).toBe(429)
      expect((yield* from("198.51.100.2", "someone else")).status).toBe(200)
    }),
  )
})
