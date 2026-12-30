import { it } from "@effect/vitest"
import type { Media, SessionResponse } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { botWorld, until, waitFor } from "../../test/bots.ts"
import { baseUrl, Server } from "../../test/httpServer.ts"
import { send, signedUp } from "../../test/support.ts"
import { AuthService } from "../auth/AuthService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { MessageService } from "../messages/MessageService.ts"
import { sha256 } from "../util.ts"
import { StickerService } from "../stickers/StickerService.ts"
import { MediaService } from "./MediaService.ts"
import { T3_THREAD_HEADER } from "../mcp/routes.ts"

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 10, 11, 12, 13, 14, 15, 16, 17])

type Session = typeof SessionResponse.Type

/** Ann owns a Group with Ben; Zed is in none. Each has a session. */
const world = Effect.gen(function* () {
  const [ann, ben, zed] = [yield* signedUp("ann"), yield* signedUp("ben"), yield* signedUp("zed")]
  const groups = yield* GroupService
  const { group, room } = yield* groups.create(ann.person.id, "Team", "general", [])
  const invite = yield* groups.createInvite(ann.person.id, group.id, 3_600_000, null)
  yield* groups.join(ben.person.id, invite.code)
  return { ann, ben, zed, conversationId: room.conversationId }
})

const upload = (
  url: string,
  token: string | null,
  bytes: Uint8Array | string,
  contentType: string,
  meta: object | string | null = { name: "pic" },
  extra: Record<string, string> = {},
) =>
  Effect.promise(async () => {
    const headers: Record<string, string> = { "content-type": contentType, ...extra }
    if (token) headers["authorization"] = `Bearer ${token}`
    if (meta !== null) headers["x-nawah-media"] = typeof meta === "string" ? meta : JSON.stringify(meta)
    const res = await fetch(`${url}/api/media`, { method: "POST", headers, body: bytes as BodyInit })
    const text = await res.text()
    return {
      status: res.status,
      headers: res.headers,
      json: (text ? JSON.parse(text) : null) as Media & { message?: string },
    }
  })

const ticketFor = (s: Session) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const [row] = yield* sql<{ id: string }>`SELECT id FROM sessions WHERE token_hash = ${sha256(s.token)}`
    return (yield* (yield* MediaService).ticket(s.person.id, row!.id as never)).ticket
  })

const get = (url: string, id: string, ticket: string | null, headers: Record<string, string> = {}) =>
  Effect.promise(async () => {
    const res = await fetch(`${url}/api/media/${id}${ticket ? `?ticket=${ticket}` : ""}`, { headers })
    return { status: res.status, headers: res.headers, bytes: new Uint8Array(await res.arrayBuffer()) }
  })

const asAlbum = (id: string) => ({ _tag: "media", items: [{ _tag: "upload", mediaId: id }] }) as never

it.layer(Server, { timeout: 120_000 })("media routes", (it) => {
  it.effect("uploads a photo and serves it, with the safety headers, to its uploader", () =>
    Effect.gen(function* () {
      const url = yield* baseUrl
      const { ann } = yield* world
      const up = yield* upload(url, ann.token, PNG, "image/png", { name: "me.png", width: 4, height: 2 })
      expect(up.status).toBe(201)
      expect(up.json).toMatchObject({
        kind: "image",
        contentType: "image/png",
        name: "me.png",
        size: PNG.length,
        width: 4,
        height: 2,
      })
      expect(up.json.id).toMatch(/^md_/)
      const res = yield* get(url, up.json.id, yield* ticketFor(ann))
      expect(res.status).toBe(200)
      expect(res.bytes).toEqual(PNG)
      expect(res.headers.get("content-type")).toBe("image/png")
      expect(res.headers.get("x-content-type-options")).toBe("nosniff")
      expect(res.headers.get("content-security-policy")).toBe("sandbox")
      expect(res.headers.get("accept-ranges")).toBe("bytes")
    }),
  )

  it.effect("a sticker's file and sound are for anyone signed in, also once deleted; other uploads stay private", () =>
    Effect.gen(function* () {
      const url = yield* baseUrl
      const { ann, zed } = yield* world
      const stickers = yield* StickerService
      const pic = (yield* upload(url, ann.token, PNG, "image/png")).json
      const sound = (yield* upload(url, ann.token, "aac", "audio/aac", { name: "s", durationMs: 900 })).json
      const other = (yield* upload(url, ann.token, PNG, "image/png")).json
      const t = yield* ticketFor(zed)
      expect((yield* get(url, pic.id, t)).status).toBe(404)
      const pack = yield* stickers.createPack(ann.person.id, "Mine", "private", null)
      const st = yield* stickers.add(ann.person.id, pack.id, pic.id, {
        name: "wave",
        tags: ["👋"],
        soundMediaId: sound.id,
      })
      expect((yield* get(url, pic.id, t)).bytes).toEqual(PNG)
      const played = yield* get(url, sound.id, t)
      expect([played.status, played.headers.get("content-type")]).toEqual([200, "audio/aac"])
      expect((yield* get(url, other.id, t)).status).toBe(404)
      expect((yield* get(url, pic.id, null)).status).toBe(404)
      yield* stickers.remove(ann.person.id, st.id)
      expect((yield* get(url, pic.id, t)).status).toBe(200)
      yield* stickers.deletePack(ann.person.id, pack.id)
      expect((yield* get(url, sound.id, t)).status).toBe(200)
    }),
  )

  it.effect("picks the kind from the type; voice keeps its waveform; html, svg and pdf are served as downloads", () =>
    Effect.gen(function* () {
      const url = yield* baseUrl
      const { ann } = yield* world
      const kind = (type: string, meta: object = { name: "x" }) =>
        Effect.map(upload(url, ann.token, "bytes", type, meta), (r) => r.json.kind)
      expect(yield* kind("video/mp4")).toBe("video")
      expect(yield* kind("audio/ogg")).toBe("audio")
      expect(yield* kind("application/zip")).toBe("file")
      const voice = yield* upload(url, ann.token, "opus", "audio/ogg", {
        name: "v",
        kind: "voice",
        durationMs: 12000,
        waveform: [0, 31, 5],
      })
      expect(voice.json).toMatchObject({ kind: "voice", durationMs: 12000, waveform: [0, 31, 5] })
      expect((yield* upload(url, ann.token, "opus", "audio/ogg", { name: "v", waveform: [32] })).status).toBe(400)

      const t = yield* ticketFor(ann)
      for (const [type, name] of [
        ["text/html", "page.html"],
        ["application/pdf", "doc.pdf"],
        ["application/octet-stream", "ünï code.bin"],
      ] as const) {
        const up = yield* upload(url, ann.token, "<script>alert(1)</script>", type, { name })
        const res = yield* get(url, up.json.id, t)
        expect(res.headers.get("content-type")).toBe("application/octet-stream")
        expect(res.headers.get("content-disposition")).toBe(`attachment; filename*=UTF-8''${encodeURIComponent(name)}`)
        expect(res.headers.get("x-content-type-options")).toBe("nosniff")
        expect(res.headers.get("content-security-policy")).toBe("sandbox")
      }
      // A video is inline.
      const vid = yield* upload(url, ann.token, "mp4", "video/mp4")
      expect((yield* get(url, vid.json.id, t)).headers.get("content-type")).toBe("video/mp4")
    }),
  )

  it.effect("an image type we don't sniff (svg, bmp, tiff) is stored as a file and served as a download", () =>
    Effect.gen(function* () {
      const url = yield* baseUrl
      const { ann } = yield* world
      const t = yield* ticketFor(ann)
      for (const [type, name, meta] of [
        ["image/svg+xml", "logo.svg", {}],
        ["image/bmp", "a.bmp", { kind: "file" }],
        ["image/tiff", "scan.tiff", { kind: "image" }],
      ] as const) {
        const up = yield* upload(url, ann.token, "<svg onload=alert(1)/>", type, { name, ...meta })
        expect(up.status).toBe(201)
        expect(up.json).toMatchObject({ kind: "file", contentType: type })
        const res = yield* get(url, up.json.id, t)
        expect(res.headers.get("content-disposition")).toBe(`attachment; filename*=UTF-8''${encodeURIComponent(name)}`)
        expect(res.headers.get("content-type")).toBe("application/octet-stream")
      }
      // A declared jpeg/png/webp/gif must still be one.
      expect((yield* upload(url, ann.token, "<html>", "image/png")).status).toBe(400)
      expect((yield* upload(url, ann.token, "<svg/>", "image/gif")).status).toBe(400)
    }),
  )

  it.effect("a number past Postgres integer is a 400 before anything is stored; the largest one is kept", () =>
    Effect.gen(function* () {
      const url = yield* baseUrl
      const { ann } = yield* world
      const sql = yield* SqlClient.SqlClient
      const count = () => Effect.map(sql<{ n: number }>`SELECT count(*)::int AS n FROM media`, ([r]) => r!.n)
      const before = yield* count()
      for (const over of [{ width: 2_147_483_648 }, { height: 1e12 }, { durationMs: 2_147_483_648 }]) {
        expect((yield* upload(url, ann.token, PNG, "image/png", { name: "x", ...over })).status).toBe(400)
      }
      expect(yield* count()).toBe(before)
      const max = yield* upload(url, ann.token, PNG, "image/png", { name: "x", width: 2_147_483_647 })
      expect(max.status).toBe(201)
      expect(max.json.width).toBe(2_147_483_647)
    }),
  )

  it.effect("refuses bad uploads: no or wrong credentials, wrong bytes, empty, no metadata", () =>
    Effect.gen(function* () {
      const url = yield* baseUrl
      const { ann } = yield* world
      expect((yield* upload(url, null, PNG, "image/png")).status).toBe(401)
      expect((yield* upload(url, "not-a-token", PNG, "image/png")).status).toBe(401)
      expect((yield* upload(url, ann.token, "<html>", "image/png")).status).toBe(400)
      expect((yield* upload(url, ann.token, PNG, "image/jpeg")).status).toBe(400)
      expect((yield* upload(url, ann.token, "", "image/png")).status).toBe(400)
      expect((yield* upload(url, ann.token, PNG, "image/png", null)).status).toBe(400)
      expect((yield* upload(url, ann.token, PNG, "image/png", "{not json")).status).toBe(400)
      expect((yield* upload(url, ann.token, PNG, "image/png", { name: "x", kind: "video" })).status).toBe(400)
    }),
  )

  it.effect("a file over 100 MB is refused with 413", () =>
    Effect.gen(function* () {
      const url = yield* baseUrl
      const { ann } = yield* world
      const big = new Uint8Array(100 * 1024 * 1024 + 1)
      const res = yield* Effect.promise(() =>
        fetch(`${url}/api/media`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${ann.token}`,
            "content-type": "application/octet-stream",
            "x-nawah-media": '{"name":"big"}',
          },
          body: big,
        }).then(
          (r) => r.status,
          () => 413,
        ),
      )
      expect(res).toBe(413)
    }),
  )

  it.effect("30 uploads a minute per person; the 31st gets 429 and others are unaffected", () =>
    Effect.gen(function* () {
      const url = yield* baseUrl
      const { ann, ben } = yield* world
      for (let i = 0; i < 30; i++) expect((yield* upload(url, ann.token, "x", "text/plain")).status).toBe(201)
      const over = yield* upload(url, ann.token, "x", "text/plain")
      expect(over.status).toBe(429)
      expect(Number(over.headers.get("retry-after"))).toBeGreaterThan(0)
      expect((yield* upload(url, ben.token, "x", "text/plain")).status).toBe(201)
    }),
  )

  it.effect("answers byte ranges with 206, and 416 when nothing is left", () =>
    Effect.gen(function* () {
      const url = yield* baseUrl
      const { ann } = yield* world
      const up = yield* upload(url, ann.token, "0123456789", "video/mp4")
      const t = yield* ticketFor(ann)
      const range = (h: string) => get(url, up.json.id, t, { range: h })
      const text = (b: Uint8Array) => new TextDecoder().decode(b)
      const a = yield* range("bytes=2-5")
      expect([a.status, text(a.bytes), a.headers.get("content-range"), a.headers.get("content-length")]).toEqual([
        206,
        "2345",
        "bytes 2-5/10",
        "4",
      ])
      const open = yield* range("bytes=7-")
      expect([open.status, text(open.bytes), open.headers.get("content-range")]).toEqual([206, "789", "bytes 7-9/10"])
      const tail = yield* range("bytes=-3")
      expect([tail.status, text(tail.bytes)]).toEqual([206, "789"])
      const clipped = yield* range("bytes=8-99")
      expect([clipped.status, text(clipped.bytes)]).toEqual([206, "89"])
      const gone = yield* range("bytes=10-")
      expect([gone.status, gone.headers.get("content-range")]).toEqual([416, "bytes */10"])
      const junk = yield* range("pages=1-2")
      expect([junk.status, text(junk.bytes)]).toEqual([200, "0123456789"])
    }),
  )

  it.effect("deny: no ticket, a made-up ticket, a stranger's ticket, an unknown id are all 404", () =>
    Effect.gen(function* () {
      const url = yield* baseUrl
      const { ann, zed } = yield* world
      const up = yield* upload(url, ann.token, PNG, "image/png")
      expect((yield* get(url, up.json.id, null)).status).toBe(404)
      expect((yield* get(url, up.json.id, "made-up")).status).toBe(404)
      expect((yield* get(url, up.json.id, yield* ticketFor(zed))).status).toBe(404)
      expect((yield* get(url, "md_00000000-0000-0000-0000-000000000000", yield* ticketFor(ann))).status).toBe(404)
    }),
  )

  it.effect(
    "a participant gets media of an undeleted message; a stranger never; delete takes it away from everyone, its uploader too",
    () =>
      Effect.gen(function* () {
        const url = yield* baseUrl
        const messages = yield* MessageService
        const { ann, ben, zed, conversationId } = yield* world
        const up = yield* upload(url, ann.token, PNG, "image/png")
        const [tBen, tZed, tAnn] = [yield* ticketFor(ben), yield* ticketFor(zed), yield* ticketFor(ann)]
        // Not yet in any message: only the uploader.
        expect((yield* get(url, up.json.id, tBen)).status).toBe(404)
        const m = yield* send(ann.person.id, conversationId, "look", { content: asAlbum(up.json.id) })
        expect((yield* get(url, up.json.id, tBen)).status).toBe(200)
        expect((yield* get(url, up.json.id, tZed)).status).toBe(404)
        expect((yield* get(url, up.json.id, tAnn)).status).toBe(200)
        yield* messages.delete(ann.person.id, m.id)
        expect((yield* get(url, up.json.id, tBen)).status).toBe(404)
        expect((yield* get(url, up.json.id, tAnn)).status).toBe(404)
      }),
  )

  it.effect("a ticket lasts an hour and ends with its session", () =>
    Effect.gen(function* () {
      const media = yield* MediaService
      const auth = yield* AuthService
      const url = yield* baseUrl
      const { ann } = yield* world
      const up = yield* upload(url, ann.token, PNG, "image/png")
      const t = yield* ticketFor(ann)
      expect(yield* media.open(t, up.json.id)).not.toBeNull()
      yield* TestClock.adjust("59 minutes")
      expect(yield* media.open(t, up.json.id)).not.toBeNull()
      yield* TestClock.adjust("2 minutes")
      expect(yield* media.open(t, up.json.id)).toBeNull()

      const fresh = yield* ticketFor(ann)
      expect(yield* media.open(fresh, up.json.id)).not.toBeNull()
      yield* auth.signOut(ann.token)
      expect(yield* media.open(fresh, up.json.id)).toBeNull()
    }),
  )

  it.effect("a Bot uploads with its connector's credentials and can send what it uploaded", () =>
    Effect.gen(function* () {
      const url = yield* baseUrl
      const w = yield* botWorld()
      const groups = yield* GroupService
      const sql = yield* SqlClient.SqlClient
      const { group, room } = yield* groups.create(w.owner.id, "Bots", "general", [])
      yield* groups.addBot(w.owner.id, group.id, w.bot.id)
      yield* send(w.owner.id, room.conversationId, `@${w.bot.handle} hi`)
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      const [turn] = yield* waitFor(
        sql<{ t3ThreadId: string | null }>`SELECT t3_thread_id FROM bot_turns WHERE bot_id = ${w.bot.id}`,
        (rows) => rows[0]?.t3ThreadId != null,
      )
      const asBot = { [T3_THREAD_HEADER]: turn!.t3ThreadId! }
      // The token alone, or an unknown thread, is no Bot.
      expect((yield* upload(url, w.token, PNG, "image/png", { name: "b" })).status).toBe(401)
      expect(
        (yield* upload(url, w.token, PNG, "image/png", { name: "b" }, { [T3_THREAD_HEADER]: "nope" })).status,
      ).toBe(401)
      const up = yield* upload(url, w.token, PNG, "image/png", { name: "b.png" }, asBot)
      expect(up.status).toBe(201)
      const m = yield* (yield* MessageService).send({
        conversationId: room.conversationId,
        authorId: w.bot.id,
        body: "",
        content: asAlbum(up.json.id),
        clientId: null,
        threadRootId: null,
        alsoSentToRoom: false,
      })
      expect(m.content).toMatchObject({ _tag: "media", items: [{ id: up.json.id }] })

      // Deny: once the turn is over, the Bot's thread is no Bot (same rule as the MCP tools).
      yield* sql`UPDATE bot_turns SET state = 'completed' WHERE bot_id = ${w.bot.id}`
      expect((yield* upload(url, w.token, PNG, "image/png", { name: "late.png" }, asBot)).status).toBe(401)
    }),
  )
})
