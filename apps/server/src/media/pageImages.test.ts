import { it } from "@effect/vitest"
import { OPEN_RULES, type ConversationId, type Message, type Person } from "@nawah/contracts"
import { Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { botWorld, history, thread, until, waitFor } from "../../test/bots.ts"
import { makeTestApp, person, send, signedUp } from "../../test/support.ts"
import { OPEN_SETTINGS } from "../config/ownerSettings.ts"
import { GroupService } from "../groups/GroupService.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { MessageService } from "../messages/MessageService.ts"
import { sha256 } from "../util.ts"
import { emptyTrash } from "../messages/MessagePruner.ts"
import { MediaService, PAGE_IMAGES_PER_MINUTE } from "./MediaService.ts"
import { FIRST, sweepMedia } from "./MediaSweeper.ts"
import { MAX_PAGE_IMAGE_BYTES, MAX_PAGE_IMAGES, PAGE_IMAGES_PENDING_MS, pageImageUrls } from "./pageImages.ts"
import { Remote, RemoteError } from "./Remote.ts"

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const png = (size = 12) => new Uint8Array(size).map((_, i) => PNG[i] ?? 1)

/** `/ok…` is a png, `/mb…` one of 1 MB, `/hang…` never answers, `/html…` isn't an image, anything else 404s; `private.example` is on the LAN. */
const fetched: Array<string> = []
const internet = Layer.succeed(
  Remote,
  Remote.of({
    resolve: (host) => Effect.succeed([host === "private.example" ? "10.0.0.1" : "93.184.216.34"]),
    get: ({ url, maxBytes }) => {
      fetched.push(url.href)
      const answer = (status: number, body: Uint8Array) =>
        Effect.succeed({ status, location: null, contentType: "image/png", body })
      const file = (contentType: string, text: string, location: string | null = null) =>
        Effect.succeed({ status: location ? 302 : 200, location, contentType, body: new TextEncoder().encode(text) })
      if (url.pathname.includes("/chart.js@")) return file("application/javascript; charset=utf-8", "let chart")
      if (url.pathname.includes("/style@")) return file("text/css", "p{}")
      if (url.pathname.includes("/page@")) return file("text/html", "<html>")
      if (url.pathname.includes("/away@")) return file("text/javascript", "", "https://evil.example/x.js")
      if (url.pathname.startsWith("/hang")) return Effect.never
      if (url.pathname.startsWith("/html")) return answer(200, new TextEncoder().encode("<html>"))
      if (url.pathname.startsWith("/mb"))
        return maxBytes < 1024 * 1024
          ? Effect.fail(new RemoteError({ reason: "too big" }))
          : answer(200, png(1024 * 1024))
      if (url.pathname.startsWith("/2mb"))
        return maxBytes < 2 * 1024 * 1024
          ? Effect.fail(new RemoteError({ reason: "too big" }))
          : answer(200, png(2 * 1024 * 1024))
      return url.pathname.startsWith("/ok") ? answer(200, png()) : answer(404, new Uint8Array())
    },
  }),
)

const img = (url: string) => `<img src="${url}">`
let run = 0
/** URLs no other test used, since fetched ones are kept for a day. */
const fresh = (kind: string, count: number) => {
  const r = ++run
  return Array.from({ length: count }, (_, i) => `https://img.example/${kind}/${r}/${i}.png`)
}

const post = (authorId: string, conversationId: ConversationId, body: string) =>
  Effect.flatMap(MessageService, (m) =>
    m.send({
      conversationId,
      authorId,
      body,
      clientId: null,
      threadRootId: null,
      alsoSentToRoom: false,
      kind: "bot-html",
      ref: "Page",
    }),
  )

/** The message once its images are in. */
const settled = (viewer: Person, conversationId: ConversationId, id: string) =>
  waitFor(
    Effect.map(history(viewer, conversationId), (all) => all.find((m) => m.id === id)!),
    (m) => m.pageImages !== null,
  )
const urlsOf = (m: Message) => m.pageImages!.map((i) => i.url)

it("takes the first 30 different URLs", () => {
  const all = Array.from({ length: 40 }, (_, i) => `https://img.example/${i}.png`)
  expect(pageImageUrls(img(all[0]!) + all.map(img).join(""))).toEqual(all.slice(0, MAX_PAGE_IMAGES))
})

it.layer(makeTestApp(PhotoStore.layerMemory, { remote: internet }), { timeout: 120_000 })("page images", (it) => {
  it.effect("a page is posted at once and its images follow, for exactly the people who can read it", () =>
    Effect.gen(function* () {
      const messages = yield* MessageService
      const media = yield* MediaService
      const groups = yield* GroupService
      const sql = yield* SqlClient.SqlClient
      const w = yield* botWorld()
      const [ben, zed] = [yield* signedUp("ben"), yield* signedUp("zed")]
      const { group, room } = yield* groups.create(w.owner.id, "Team", "general", [])
      yield* groups.addBot(w.owner.id, group.id, w.bot.id)
      const invite = yield* groups.createInvite(w.owner.id, group.id, 3_600_000, null)
      yield* groups.join(ben.person.id, invite.code)

      const [url] = fresh("ok", 1)
      const m = yield* post(w.bot.id, room.conversationId, `${img(`${url}?a=1&amp;b=2`)}${img(`${url}?a=1&amp;b=2`)}`)
      expect(m.pageImages).toBeNull()
      const page = yield* settled(ben.person as Person, room.conversationId, m.id)
      expect(page.pageImages).toMatchObject([
        { url: `${url}?a=1&b=2`, media: { kind: "image", contentType: "image/png" } },
      ])
      expect(page.body).toBe(m.body)

      const id = page.pageImages![0]!.media.id
      const opens = (s: typeof ben) =>
        Effect.gen(function* () {
          const [row] = yield* sql<{ id: string }>`SELECT id FROM sessions WHERE token_hash = ${sha256(s.token)}`
          const { ticket } = yield* media.ticket(s.person.id, row!.id as never)
          return (yield* media.open(ticket, id)) !== null
        })
      expect(yield* opens(ben)).toBe(true)
      expect(yield* opens(zed)).toBe(false)
      yield* messages.delete(w.owner.id, m.id)
      expect(yield* opens(ben)).toBe(false)
      expect(
        (yield* history(ben.person as Person, room.conversationId)).find((x) => x.id === m.id)?.pageImages ?? [],
      ).toEqual([])
    }),
  )

  it.effect("library files at an exact version are kept once; anything else is never asked for", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const js = "https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.js"
      const css = "https://unpkg.com/style@1.0.0/style.css"
      const never = ["https://cdn.jsdelivr.net/npm/chart.js@4/x.js", "https://evil.example/chart.js@4.4.1/x.js"]
      // Not a script, and one that leads to another site.
      const bad = ["https://unpkg.com/page@1.0.0/x.js", "https://unpkg.com/away@1.0.0/x.js"]
      const body = `<link rel="stylesheet" href="${css}">${[js, ...never, ...bad].map((u) => `<script src="${u}"></script>`).join("")}`
      const m = yield* post(w.bot.id, w.chat.id, body)
      const page = yield* settled(w.owner, w.chat.id, m.id)
      expect(page.pageImages!.map((i) => [i.url, i.media.kind, i.media.contentType])).toEqual([
        [css, "file", "text/css"],
        [js, "file", "text/javascript"],
      ])
      expect(page.body).toBe(body)
      for (const url of [...never, "https://evil.example/x.js"]) expect(fetched).not.toContain(url)
      // An exact version never changes: a month later it isn't fetched again.
      const sql = yield* SqlClient.SqlClient
      yield* sql`UPDATE media SET fetched_at = fetched_at - ${30 * 86_400_000}::float8`
      yield* settled(w.owner, w.chat.id, (yield* post(w.bot.id, w.chat.id, body)).id)
      expect(fetched.filter((u) => u === js)).toHaveLength(1)
    }),
  )

  it.effect("a library file stays while a page uses it, and from the moment a new page takes it from the cache", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const messages = yield* MessageService
      const media = yield* MediaService
      const sql = yield* SqlClient.SqlClient
      const url = "https://unpkg.com/chart.js@9.9.9/x.js"
      const body = `<script src="${url}"></script>`
      const monthOld = sql`
        UPDATE media SET fetched_at = fetched_at - ${30 * 86_400_000}::float8, created_at = created_at - ${30 * 86_400_000}::float8
        WHERE source_url_hash = ${sha256(url)}`
      const there = Effect.map(sql`SELECT 1 FROM media WHERE source_url_hash = ${sha256(url)}`, (r) => r.length === 1)
      const sweep = Effect.andThen(sweepMedia(FIRST), emptyTrash())

      const first = yield* settled(w.owner, w.chat.id, (yield* post(w.bot.id, w.chat.id, body)).id)
      yield* monthOld
      yield* sweep
      expect(yield* there).toBe(true)

      // The page goes. Taken from the cache by another one that doesn't hang on it yet, the file isn't free.
      yield* sql`DELETE FROM message_media WHERE message_id = ${first.id}`
      const taken = yield* media.pageFile(w.bot.id, url, "script", 1024)
      expect(taken.id).toBe(first.pageImages![0]!.media.id)
      yield* sweep
      expect(yield* there).toBe(true)
      const second = yield* settled(w.owner, w.chat.id, (yield* post(w.bot.id, w.chat.id, body)).id)
      expect(urlsOf(second)).toEqual([url])
      expect(fetched.filter((u) => u === url)).toHaveLength(1)

      // Nobody uses or asks for it any more: gone, and fetched again for the next page.
      yield* messages.delete(w.bot.id as never, second.id)
      yield* monthOld
      yield* sweep
      expect(yield* there).toBe(false)
      const third = yield* settled(w.owner, w.chat.id, (yield* post(w.bot.id, w.chat.id, body)).id)
      expect(urlsOf(third)).toEqual([url])
      expect(fetched.filter((u) => u === url)).toHaveLength(2)
    }),
  )

  it.effect("images that fail are left out; the page and the others stay", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const [ok] = fresh("ok", 1)
      const bad = ["https://img.example/gone.png", "https://img.example/html.png", "https://private.example/ok.png"]
      const m = yield* post(w.bot.id, w.chat.id, [bad[0]!, ok!, bad[1]!, bad[2]!].map(img).join(""))
      expect(urlsOf(yield* settled(w.owner, w.chat.id, m.id))).toEqual([ok])
      const none = yield* post(w.bot.id, w.chat.id, bad.map(img).join(""))
      expect(urlsOf(yield* settled(w.owner, w.chat.id, none.id))).toEqual([])
      expect(fetched.some((u) => u.includes("private.example"))).toBe(false)
      const plain = yield* post(w.bot.id, w.chat.id, "<p>no images</p>")
      expect(plain.pageImages).toEqual([])
    }),
  )

  it.effect(
    "a page of 30 images gets them all without using up the Bot's uploads; the fourth such page is limited",
    () =>
      Effect.gen(function* () {
        const media = yield* MediaService
        const w = yield* botWorld()
        for (let i = 0; i < PAGE_IMAGES_PER_MINUTE / MAX_PAGE_IMAGES; i++) {
          const all = fresh("ok", MAX_PAGE_IMAGES)
          const m = yield* post(w.bot.id, w.chat.id, all.map(img).join(""))
          expect(urlsOf(yield* settled(w.owner, w.chat.id, m.id))).toEqual(all)
        }
        const over = yield* post(w.bot.id, w.chat.id, img(fresh("ok", 1)[0]!))
        expect(urlsOf(yield* settled(w.owner, w.chat.id, over.id))).toEqual([])
        yield* media.admit(w.bot.id)
      }),
  )

  it.effect("a page's images fit its byte limit", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const m = yield* post(w.bot.id, w.chat.id, fresh("mb", 10).map(img).join(""))
      const page = yield* settled(w.owner, w.chat.id, m.id)
      expect(page.pageImages!.length).toBe(6)
      expect(page.pageImages!.reduce((sum, i) => sum + i.media.size, 0)).toBeLessThanOrEqual(MAX_PAGE_IMAGE_BYTES)
    }),
  )

  it.effect("while a site hangs, the Bot's turn goes on; the page settles at the time limit with what it has", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const hello = yield* send(w.owner.id, w.chat.id, "show me")
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      const [ok] = fresh("ok", 1)
      // Twelve that hang: two rounds of 6, so only the page's own limit ends them.
      const html = [ok!, ...fresh("hang", 12)].map(img).join("")
      yield* w.fake.emit(w.bot.id, (turnId) => ({ _tag: "Html", turnId, page: { title: "Page", html } }))
      yield* w.fake.emit(w.bot.id, (turnId) => ({ _tag: "Completed", turnId, text: "All done" }))
      const replies = yield* waitFor(
        Effect.map(thread(w.owner, hello.id), (t) => t.replies),
        (r) => r.some((m) => m.kind === "bot-reply" && m.body === "All done" && !m.streaming),
      )
      const page = replies.find((m) => m.kind === "bot-html")!
      expect(page.pageImages).toBeNull()
      yield* until(
        () => fetched.filter((u) => u.includes("/hang/")).length,
        (n) => n >= 6,
      )
      yield* TestClock.adjust("15 seconds")
      const after = yield* waitFor(
        Effect.map(thread(w.owner, hello.id), (t) => t.replies.find((m) => m.id === page.id)!),
        (m) => m.pageImages !== null,
      )
      expect(urlsOf(after)).toEqual([ok])
      expect(after.seq).toBe(page.seq)
    }),
  )

  it.effect("a page whose images never came (a restart, or posted before images) reads as having none", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const w = yield* botWorld()
      const m = yield* post(w.bot.id, w.chat.id, "<p>old</p>")
      yield* sql`UPDATE messages SET page_images = NULL WHERE id = ${m.id}`
      const read = Effect.map(history(w.owner, w.chat.id), (all) => all.find((x) => x.id === m.id)!.pageImages)
      expect(yield* read).toBeNull()
      yield* TestClock.adjust(PAGE_IMAGES_PENDING_MS)
      expect(yield* read).toEqual([])
    }),
  )
})

it.layer(
  makeTestApp(PhotoStore.layerMemory, {
    remote: internet,
    owner: { ...OPEN_SETTINGS, rules: { ...OPEN_RULES, maxFileMb: 1 } },
  }),
  { timeout: 120_000 },
)("NAWAH_MAX_FILE_MB=1", (it) => {
  it.effect("holds for an image sent by URL too", () =>
    Effect.gen(function* () {
      const media = yield* MediaService
      const ann = yield* person("ann")
      expect((yield* media.fromUrl(ann.id, "https://img.example/mb/cap.png")).size).toBe(1024 * 1024)
      expect((yield* Effect.flip(media.fromUrl(ann.id, "https://img.example/2mb/cap.png")))._tag).toBe("Invalid")
    }),
  )
})
