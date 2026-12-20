import { BunHttpServer } from "@effect/platform-bun"
import { it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { waitFor } from "../../test/bots.ts"
import { connect, connectionsApp } from "../../test/connections.ts"
import { groupWith, send } from "../../test/support.ts"
import { GroupService } from "../groups/GroupService.ts"
import { ConnectionService } from "./ConnectionService.ts"
import { ConnectionRoutes } from "./routes.ts"
import { WEB_CHAT_LIMIT } from "./webChat.ts"

const app = connectionsApp()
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
      const later = yield* call(`${hook}/replies?since=${got.json.replies[0].sentAt}`)
      expect(later.json.replies).toEqual([])
      // Another kind's endpoint doesn't take a webhook's key.
      expect((yield* post(`${hook}/email`, { from: "a@b.co", text: "x" })).status).toBe(404)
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
      // Another visitor sees only their own chat.
      const other = yield* post(`/api/chat/${c.id}/messages`, { text: "hello" })
      const theirs = yield* call(`/api/chat/${c.id}/messages?visitor=${other.json.visitor}`)
      expect(theirs.json.messages.map((m: { text: string }) => m.text)).toEqual(["hello"])
      // A guessed token sees nothing.
      expect((yield* call(`/api/chat/${c.id}/messages?visitor=${"a".repeat(43)}`)).json.messages).toEqual([])

      // Same IP (two visitors so far): the window is full after WEB_CHAT_LIMIT messages.
      let last = 0
      for (let i = 3; i <= WEB_CHAT_LIMIT.messages; i++)
        last = (yield* post(`/api/chat/${c.id}/messages`, { text: `msg ${i}`, visitor })).status
      expect(last).toBe(200)
      const limited = yield* post(`/api/chat/${c.id}/messages`, { text: "one too many", visitor })
      expect(limited.status).toBe(429)
      expect(limited.headers.get("retry-after")).toBe("60")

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
