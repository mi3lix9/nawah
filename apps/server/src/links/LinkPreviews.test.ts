import { it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { eventually, groupWith, makeTestApp, person, send } from "../../test/support.ts"
import { ChannelService } from "../channels/ChannelService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { MediaService } from "../media/MediaService.ts"
import { Remote, type RemoteResponse } from "../media/Remote.ts"
import { MessageService } from "../messages/MessageService.ts"
import { LinkPreviews } from "./LinkPreviews.ts"
import { PageMetas } from "./PageMetas.ts"

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const html = (s: string): RemoteResponse => ({
  status: 200,
  location: null,
  contentType: "text/html; charset=utf-8",
  body: new TextEncoder().encode(s),
})
const PAGES: Record<string, RemoteResponse> = {
  "https://news.example/a": html(
    `<head><meta property="og:title" content="Big news"><meta property="og:description" content="It happened">
     <meta property="og:image" content="/cover.png"></head>`,
  ),
  "https://news.example/b": html(`<head><title>Second</title></head>`),
  "https://news.example/empty": html(`<p>nothing</p>`),
  "https://news.example/cover.png": { status: 200, location: null, contentType: "image/png", body: PNG },
}
const fetched: Array<string> = []
const internet = Layer.succeed(
  Remote,
  Remote.of({
    resolve: (host) => Effect.succeed(host === "news.example" ? ["93.184.216.34"] : ["10.0.0.1"]),
    get: ({ url }) => {
      fetched.push(url.href)
      return Effect.succeed(
        PAGES[url.href] ?? { status: 404, location: null, contentType: null, body: new Uint8Array() },
      )
    },
  }),
)

it.layer(makeTestApp(PhotoStore.layerMemory, { remote: internet }), { timeout: 120_000 })("link previews", (it) => {
  it.effect("the composer's preview is fetched once, kept, and its image opens for anyone signed in", () =>
    Effect.gen(function* () {
      const previews = yield* LinkPreviews
      const [x, y] = [yield* person("x"), yield* person("y")]
      const p = yield* previews.preview(x.id, "https://news.example/a")
      expect(p).toMatchObject({ siteName: "news.example", title: "Big news", description: "It happened" })
      expect(p!.image).toMatchObject({ kind: "image", contentType: "image/png" })
      const before = fetched.length
      expect(yield* previews.preview(y.id, "https://news.example/a")).toEqual(p)
      expect(fetched.length).toBe(before)
      expect(yield* previews.preview(x.id, "https://news.example/empty")).toBeNull()
      expect(yield* previews.preview(x.id, "https://private.example/")).toBeNull()
      expect(yield* previews.cached("https://private.example/")).toBeNull()
      expect(yield* previews.cached("https://news.example/never")).toBeUndefined()
    }),
  )

  it.effect("a message previews its first link, a chosen one, or none; edits follow; the author removes it", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann, ben],
        rooms: [room],
      } = yield* groupWith(["ann", "ben"])
      const c = room!.conversationId
      // Kept already (the composer asked): on the message at once.
      yield* (yield* LinkPreviews).preview(ann!.id, "https://news.example/a")
      const auto = yield* send(ann!.id, c, "look https://news.example/a and https://news.example/b")
      expect(auto.linkPreview).toMatchObject({ url: "https://news.example/a", title: "Big news" })
      // Not kept yet: fetched in the background, then on the message.
      const chosen = yield* send(ann!.id, c, "https://news.example/a vs https://news.example/b.", {
        linkPreview: { url: "https://news.example/b" },
      })
      const later = yield* eventually(
        messages.list(ben!.id, c, null, 10).pipe(Effect.map((ms) => ms.find((m) => m.id === chosen.id)!)),
        (m) => m.linkPreview !== null,
      )
      expect(later.linkPreview).toMatchObject({ url: "https://news.example/b", title: "Second" })
      const none = yield* send(ann!.id, c, "https://news.example/a", { linkPreview: null })
      expect(none.linkPreview).toBeNull()
      expect(
        (yield* Effect.flip(send(ann!.id, c, "hi", { linkPreview: { url: "https://news.example/a" } })))._tag,
      ).toBe("Invalid")

      // An edit keeps the link while it is there, moves to the new first link, and never undoes a removal.
      const edited = yield* messages.edit(ann!.id, auto.id, "only https://news.example/a now")
      expect(edited.linkPreview?.url).toBe("https://news.example/a")
      expect((yield* messages.edit(ann!.id, auto.id, "no links")).linkPreview).toBeNull()
      expect((yield* Effect.flip(messages.removeLinkPreview(ben!.id, chosen.id)))._tag).toBe("Forbidden")
      expect((yield* messages.removeLinkPreview(ann!.id, chosen.id)).linkPreview).toBeNull()
      expect((yield* messages.edit(ann!.id, chosen.id, "https://news.example/a")).linkPreview).toBeNull()
      expect((yield* messages.edit(ann!.id, none.id, "edited https://news.example/a")).linkPreview).toBeNull()
    }),
  )

  it.effect("a finished Bot reply previews its first link", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const {
        people: [ann],
        rooms: [room],
      } = yield* groupWith(["ann"])
      yield* (yield* LinkPreviews).preview(ann!.id, "https://news.example/a")
      const m = yield* send(ann!.id, room!.conversationId, "placeholder", { linkPreview: null })
      const sql = yield* SqlClient.SqlClient
      yield* sql`UPDATE messages SET kind = 'bot-reply', link_preview_off = false WHERE id = ${m.id}`
      yield* messages.setBody(m.id, "see https://news.example/a", true)
      const streaming = (yield* messages.list(ann!.id, room!.conversationId, null, 5)).find((x) => x.id === m.id)!
      expect(streaming.linkPreview).toBeNull()
      yield* messages.setBody(m.id, "see https://news.example/a", false)
      const done = (yield* messages.list(ann!.id, room!.conversationId, null, 5)).find((x) => x.id === m.id)!
      expect(done.linkPreview?.title).toBe("Big news")
    }),
  )

  it.effect("outsiders see a public channel and invite links, nothing else", () =>
    Effect.gen(function* () {
      const metas = yield* PageMetas
      const channels = yield* ChannelService
      const groups = yield* GroupService
      const {
        people: [ann],
        group,
        rooms: [room],
      } = yield* groupWith(["ann"])
      const pub = yield* channels.create(ann!.id, {
        name: "Daily",
        handle: `daily_${Math.random().toString(36).slice(2, 7)}`,
        about: "Every day",
        visibility: "public",
      })
      const priv = yield* channels.create(ann!.id, { name: "Secret", handle: null, about: null, visibility: "private" })
      expect(yield* metas.card(`/ch/${pub.channel.id}`)).toMatchObject({
        title: "Daily",
        description: `@${pub.channel.handle} · 1 subscriber · Every day`,
        photo: null,
      })
      expect(yield* metas.card(`/feed/${pub.channel.id}`)).not.toBeNull()
      expect(yield* metas.card(`/ch/${priv.channel.id}`)).toBeNull()
      const code = yield* channels.inviteCode(ann!.id, priv.channel.id)
      expect((yield* metas.card(`/cj/${code}`))?.title).toBe("Secret")
      const invite = yield* groups.createInvite(ann!.id, group.id, 3_600_000, null)
      expect(yield* metas.card(`/join/${invite.code}`)).toMatchObject({
        title: "Team",
        description: "Join this Group on Nawah · 1 member",
      })
      expect(yield* metas.card(`/join/nope`)).toBeNull()
      expect(yield* metas.card(`/c/${room!.conversationId}`)).toBeNull()
      expect(yield* metas.card(`/ch/%E0%A4%A`)).toBeNull()
    }),
  )

  it.effect("media from a link preview opens with any ticket", () =>
    Effect.gen(function* () {
      const media = yield* MediaService
      const {
        people: [ann],
      } = yield* groupWith(["ann"])
      const p = yield* (yield* LinkPreviews).preview(ann!.id, "https://news.example/a")
      const sql = yield* SqlClient.SqlClient
      const [session] = yield* sql<{ id: string }>`SELECT id FROM sessions WHERE person_id = ${ann!.id} LIMIT 1`
      const { ticket } = yield* media.ticket(ann!.id, session!.id as never)
      expect((yield* media.open(ticket, p!.image!.id))?.media.id).toBe(p!.image!.id)
    }),
  )
})
