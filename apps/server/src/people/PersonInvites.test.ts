import { it } from "@effect/vitest"
import type { Person, PersonId, PrivacyKey, PrivacyRule } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { baseUrl, serverFor } from "../../test/httpServer.ts"
import { person, send, TestApp } from "../../test/support.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { PageMetas } from "../links/PageMetas.ts"
import { BlocksService } from "./BlocksService.ts"
import { PersonInvites } from "./PersonInvites.ts"
import { PrivacySettingsService } from "./PrivacySettingsService.ts"

const setRule = (who: Person, key: PrivacyKey, r: Partial<PrivacyRule>) =>
  Effect.flatMap(Effect.service(PrivacySettingsService), (s) =>
    s.set(who.id, key, { base: "everybody", allow: [], deny: [], ...r }),
  )
const withPhoto = (who: Person) =>
  Effect.flatMap(
    Effect.service(SqlClient.SqlClient),
    (sql) => sql`UPDATE accounts SET photo_updated_at = 7 WHERE id = ${who.id}`,
  )

it.layer(TestApp, { timeout: 120_000 })("PersonInvites", (it) => {
  it.effect("one code until I replace it, and then the old one is dead", () =>
    Effect.gen(function* () {
      const invites = yield* PersonInvites
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const code = yield* invites.code(ann.id)
      expect(code).toMatch(/^[a-z2-9]{16}$/)
      expect(yield* invites.code(ann.id)).toBe(code)
      expect(yield* invites.code(ben.id)).not.toBe(code)
      const next = yield* invites.reset(ann.id)
      expect(yield* invites.code(ann.id)).toBe(next)
      const dead = yield* Effect.flip(invites.preview(ben.id, code))
      expect(dead).toMatchObject({ _tag: "NotFound", what: "invite", id: code })
      expect((yield* Effect.flip(invites.open(ben.id, code)))._tag).toBe("NotFound")
      expect((yield* (yield* PageMetas).card(`/u/${code}`)) ?? null).toBeNull()
    }),
  )

  it.effect("opening it starts the Chat though they take no new ones, and both may write there", () =>
    Effect.gen(function* () {
      const invites = yield* PersonInvites
      const conversations = yield* ConversationService
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      yield* setRule(ann, "messages", { base: "nobody" })
      expect((yield* Effect.flip(conversations.openChat(ben.id, ann.id)))._tag).toBe("Forbidden")
      const code = yield* invites.code(ann.id)
      // A preview gives no right.
      yield* invites.preview(ben.id, code)
      expect((yield* Effect.flip(conversations.openChat(ben.id, ann.id)))._tag).toBe("Forbidden")
      const chat = yield* invites.open(ben.id, code)
      expect((yield* send(ben.id, chat.id, "hi")).body).toBe("hi")
      // Again, and after the link is replaced: the same Chat.
      expect((yield* invites.open(ben.id, code)).id).toBe(chat.id)
      yield* invites.reset(ann.id)
      expect((yield* send(ben.id, chat.id, "still here")).body).toBe("still here")
      expect((yield* conversations.home(ann.id)).length).toBe(1)
    }),
  )

  it.effect("never a request: a stranger's Chat is open at once, and one that waited is accepted", () =>
    Effect.gen(function* () {
      const invites = yield* PersonInvites
      const conversations = yield* ConversationService
      const [ann, ben, cat] = [yield* person("ann"), yield* person("ben"), yield* person("cat")]
      const code = yield* invites.code(ann.id)
      const chat = yield* invites.open(ben.id, code)
      expect(chat.request).toBeNull()
      yield* send(ben.id, chat.id, "one")
      yield* send(ben.id, chat.id, "two")
      expect((yield* conversations.get(ann.id, chat.id)).conversation.request).toBeNull()

      const asked = yield* conversations.openChat(cat.id, ann.id)
      expect(asked.request).toEqual({ from: cat.id, to: ann.id })
      yield* send(cat.id, asked.id, "one")
      expect((yield* Effect.flip(send(cat.id, asked.id, "two")))._tag).toBe("Forbidden")
      expect(yield* invites.open(cat.id, code)).toMatchObject({ id: asked.id, request: null })
      yield* send(cat.id, asked.id, "two")
    }),
  )

  it.effect("my own link shows me, and opens nothing", () =>
    Effect.gen(function* () {
      const invites = yield* PersonInvites
      const ann = yield* person("ann")
      const code = yield* invites.code(ann.id)
      expect(yield* invites.preview(ann.id, code)).toMatchObject({ personId: ann.id, mine: true })
      expect((yield* Effect.flip(invites.open(ann.id, code)))._tag).toBe("Invalid")
    }),
  )

  it.effect("a block, either way, answers exactly as a dead link", () =>
    Effect.gen(function* () {
      const invites = yield* PersonInvites
      const blocks = yield* BlocksService
      const [ann, ben, cat] = [yield* person("ann"), yield* person("ben"), yield* person("cat")]
      const code = yield* invites.code(ann.id)
      yield* (yield* ConversationService).openChat(ben.id, ann.id)
      yield* blocks.add(ann.id, ben.id)
      yield* blocks.add(cat.id, ann.id)
      const never = "a".repeat(16)
      for (const who of [ben, cat])
        for (const ask of [invites.preview, invites.open]) {
          const blocked = yield* Effect.flip(ask(who.id, code) as Effect.Effect<unknown, { _tag: string }>)
          const dead = yield* Effect.flip(ask(who.id, never) as Effect.Effect<unknown, { _tag: string }>)
          expect(JSON.stringify(blocked).replace(code, never)).toBe(JSON.stringify(dead))
        }
    }),
  )

  it.effect("the preview says name and photo as privacy allows, and nothing more", () =>
    Effect.gen(function* () {
      const invites = yield* PersonInvites
      const metas = yield* PageMetas
      const [ann, ben, cat] = [yield* person("ann"), yield* person("ben"), yield* person("cat")]
      yield* withPhoto(ann)
      const code = yield* invites.code(ann.id)
      const path = `/u/${code}`
      expect(yield* invites.preview(ben.id, code)).toEqual({
        personId: ann.id,
        displayName: "ann",
        avatarColor: ann.avatarColor,
        photoUpdatedAt: 7,
        mine: false,
      })
      expect(yield* metas.card(path)).toMatchObject({ title: "ann", photo: { key: `accounts/${ann.id}`, version: 7 } })
      expect(JSON.stringify(yield* metas.card(path))).not.toContain(ann.handle)
      yield* setRule(ann, "photo", { base: "nobody", allow: [cat.id as PersonId] })
      expect((yield* invites.preview(ben.id, code)).photoUpdatedAt).toBeNull()
      expect((yield* invites.preview(cat.id, code)).photoUpdatedAt).toBe(7)
      expect(yield* metas.card(path)).toMatchObject({ title: "ann", photo: null })
      // Hidden from one person by name: whoever they are when signed out, they don't get it that way.
      yield* setRule(ann, "photo", { deny: [ben.id] })
      expect(yield* metas.card(path)).toMatchObject({ photo: null })
    }),
  )

  it.effect("tries are limited: 30 a minute to look, 10 an hour to replace", () =>
    Effect.gen(function* () {
      const invites = yield* PersonInvites
      const [ann, ben] = [yield* person("ann"), yield* person("ben")]
      const code = yield* invites.code(ann.id)
      yield* Effect.forEach(Array.from({ length: 30 }), (_, i) => Effect.exit(invites.preview(ben.id, `guess${i}`)))
      const refused = yield* Effect.flip(invites.open(ben.id, code))
      expect(refused).toMatchObject({ _tag: "RateLimited", retryAfterMs: expect.any(Number) })
      yield* TestClock.adjust("1 minute")
      expect((yield* invites.open(ben.id, code)).kind).toBe("chat")
      yield* Effect.forEach(Array.from({ length: 10 }), () => invites.reset(ann.id))
      expect((yield* Effect.flip(invites.reset(ann.id)))._tag).toBe("RateLimited")
    }),
  )
})

const server = serverFor(TestApp)
it.layer(server, { timeout: 120_000 })("GET /api/og for a personal link", (it) => {
  it.effect("no cache keeps it, so a replaced link is gone at once", () =>
    Effect.gen(function* () {
      const base = yield* baseUrl
      const invites = yield* PersonInvites
      const ann = yield* person("Ann")
      const code = yield* invites.code(ann.id)
      const get = () => Effect.promise(() => fetch(`${base}/api/og?path=${encodeURIComponent(`/u/${code}`)}`))
      const res = yield* get()
      expect(res.headers.get("cache-control")).toBe("no-store")
      expect(yield* Effect.promise(() => res.json())).toEqual({
        title: "Ann",
        description: "Chat on Nawah",
        image: null,
      })
      yield* invites.reset(ann.id)
      expect((yield* get()).status).toBe(404)
    }),
  )
})
