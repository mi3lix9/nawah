import { it } from "@effect/vitest"
import { AgentRpcs, OPEN_MY_SERVER, PolicyDoc, ServerInfo } from "@nawah/contracts"
import { Effect, Layer, Schema } from "effect"
import { RpcClient, RpcSerialization } from "effect/rpc"
import { Socket } from "effect/socket"
import { SqlClient } from "effect/sql"
import { HttpRouter } from "effect/http"
import { BunHttpServer } from "@effect/platform-bun"
import { expect } from "vitest"
import { connect, post, wsTicket } from "../../scripts/client.ts"
import { baseUrl } from "../../test/httpServer.ts"
import { botWorld, until } from "../../test/bots.ts"
import { t3Of, tool } from "../../test/summaries.ts"
import { makeAdmin, makeTestApp, send, signedUp } from "../../test/support.ts"
import { AuthRoutes } from "../auth/routes.ts"
import { OPEN_SETTINGS, type OwnerSettings } from "../config/ownerSettings.ts"
import { GroupService } from "../groups/GroupService.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { InfoRoutes } from "../info/routes.ts"
import { RpcRoute } from "../rpc/route.ts"
import { PolicyRoutes } from "./routes.ts"
import { isSafe, SAFETY } from "./safety.ts"

const POLICIES: NonNullable<OwnerSettings["policies"]> = {
  version: "1.3",
  facts: {
    operator: "Example Company",
    contact: "help@example.com",
    childSafety: "help@example.com",
    country: "SA",
    hostCountry: null,
    host: null,
    fileHost: null,
    emailService: null,
    backupDays: null,
    logDays: null,
    authority: null,
    liability: null,
    effective: null,
    publisher: false,
    site: "https://chat.example",
    sessionDays: 30,
    keepDays: null,
    channels: true,
    stories: true,
    privacyUrl: null,
    termsUrl: "https://example.com/terms",
  },
}

const serverWith = (policies: OwnerSettings["policies"]) =>
  HttpRouter.serve(Layer.mergeAll(AuthRoutes, RpcRoute, InfoRoutes, PolicyRoutes)).pipe(
    Layer.provideMerge(BunHttpServer.layer({ port: 0 })),
    Layer.provideMerge(makeTestApp(PhotoStore.layerMemory, { owner: { ...OPEN_SETTINGS, policies } })),
  )

const get = (path: string) =>
  Effect.gen(function* () {
    const url = yield* baseUrl
    return yield* Effect.promise(async () => {
      const res = await fetch(`${url}${path}`)
      return { status: res.status, body: res.status === 200 ? ((await res.json()) as unknown) : null }
    })
  })

/** `server.*` on a socket of its own. */
const agents = (token: string) =>
  Effect.gen(function* () {
    const url = yield* baseUrl
    const ticket = yield* wsTicket(url, token)
    const protocol = RpcClient.layerProtocolSocket().pipe(
      Layer.provide([
        Socket.layerWebSocket(`${url.replace(/^http/, "ws")}/rpc?ticket=${ticket}`).pipe(
          Layer.provide(Socket.layerWebSocketConstructorGlobal),
        ),
        RpcSerialization.layerJson,
      ]),
    )
    return yield* RpcClient.make(AgentRpcs).pipe(Effect.provide(yield* Layer.build(protocol)))
  })

let n = 0
const newcomer = () => ({ email: `new${n++}@example.com`, password: "correct horse", displayName: "New Person" })
const signUp = (extra: object = {}) =>
  Effect.gen(function* () {
    const url = yield* baseUrl
    const req = newcomer()
    const res = yield* Effect.promise(() => post(url, "/api/auth/sign-up", { ...req, ...extra }))
    const sql = yield* SqlClient.SqlClient
    const rows = yield* sql<{ version: string; agreedAt: bigint }>`
      SELECT version, agreed_at FROM policy_agreements JOIN people ON people.id = person_id WHERE email = ${req.email}`
    const [{ made } = { made: 0 }] = yield* sql<{
      made: number
    }>`SELECT count(*)::int AS made FROM people WHERE email = ${req.email}`
    return { ...res, json: res.json as { token: string; message?: string; field?: string }, rows, made }
  })

const hello = (conversationId: string) => ({
  conversationId: conversationId as never,
  body: "Hello",
  clientId: `client-hello-${n++}`,
  threadRootId: null,
  alsoSentToRoom: false,
  replyToId: null,
})

it("a server is safe only with all of it", () => {
  expect(isSafe({ reports: true, blocking: true, accountDeletion: true })).toBe(true)
  for (const missing of ["reports", "blocking", "accountDeletion"] as const)
    expect(isSafe({ reports: true, blocking: true, accountDeletion: true, [missing]: false })).toBe(false)
})

it.layer(serverWith(POLICIES), { timeout: 60_000 })("a server with policies", (it) => {
  it.effect("says who runs it, without an account", () =>
    Effect.gen(function* () {
      const { body } = yield* get("/api/info")
      expect(Schema.decodeUnknownSync(ServerInfo)(body)).toMatchObject({
        operator: "Example Company",
        contact: "help@example.com",
        privacyUrl: "https://chat.example/privacy",
        termsUrl: "https://example.com/terms",
        policiesVersion: "1.3",
        // Nobody owns it yet, so nobody would answer a report.
        needsSetup: true,
        safety: false,
      })
      const sql = yield* SqlClient.SqlClient
      yield* sql`
        INSERT INTO accounts (id, kind, handle, display_name, avatar_color) VALUES ('p_o', 'person', 'owner_o', 'O', '#000')`
      yield* sql`INSERT INTO people (id, email, password_hash, created_at) VALUES ('p_o', 'o@o.test', '', 0)`
      yield* sql`UPDATE server_state SET owner_id = 'p_o'`
      expect((yield* get("/api/info")).body).toMatchObject({ needsSetup: false, safety: isSafe(SAFETY) })
    }),
  )

  it.effect("its pages are public, in both languages; another page is not there", () =>
    Effect.gen(function* () {
      const read = Schema.decodeUnknownSync(PolicyDoc)
      expect(read((yield* get("/api/policies/privacy")).body)).toMatchObject({ lang: "en", title: "Privacy Policy" })
      expect(read((yield* get("/api/policies/rules?lang=ar")).body)).toMatchObject({
        lang: "ar",
        title: "قواعد المجتمع",
      })
      expect(read((yield* get("/api/policies/support?lang=fr")).body)).toMatchObject({ lang: "en" })
      expect((yield* get("/api/policies/secrets")).status).toBe(404)
    }),
  )

  it.effect("sign-up needs an agreement to this version, and keeps its version and time", () =>
    Effect.gen(function* () {
      const none = yield* signUp()
      expect(none).toMatchObject({ status: 403, rows: [], made: 0 })
      expect(none.json.message).toContain("update Nawah")
      // An older app can't read a field it doesn't know, and would show no reason at all.
      expect(none.json.field).toBeUndefined()

      const old = yield* signUp({ agreed: { version: "1.2", oldEnough: true } })
      expect(old).toMatchObject({ status: 403, rows: [], made: 0 })
      expect(old.json.message).toContain("changed")

      expect((yield* signUp({ agreed: { version: "1.3", oldEnough: false } })).status).toBe(400)

      const ok = yield* signUp({ agreed: { version: "1.3", oldEnough: true } })
      expect(ok).toMatchObject({ status: 200, made: 1 })
      expect(ok.rows).toEqual([{ version: "1.3", agreedAt: 0n }])
      expect((yield* Effect.scoped(Effect.flatMap(agents(ok.json.token), (c) => c["server.mine"]({})))).agreed).toBe(
        true,
      )
    }),
  )

  it.effect("someone with an account reads but doesn't post until they agree", () =>
    Effect.scoped(
      Effect.gen(function* () {
        // Made past `Admission`: an account from before the policies.
        const ann = yield* signedUp("ann")
        const { room } = yield* (yield* GroupService).create(ann.person.id, "Team", "general", [])
        const client = yield* connect(yield* baseUrl, ann.token)
        const server = yield* agents(ann.token)
        expect((yield* server["server.mine"]({})).agreed).toBe(false)

        yield* client["messages.list"]({ conversationId: room.conversationId, beforeSeq: null, limit: 10 })
        for (const post of [
          client["messages.send"](hello(room.conversationId)),
          client["messages.edit"]({ messageId: "m_none" as never, body: "x" }),
          client["messages.forward"]({
            messageIds: ["m_none" as never],
            toConversationId: room.conversationId,
            hideSender: false,
            clientId: "client-fwd",
          }),
          client["stories.post"]({
            groupId: null,
            content: { _tag: "text", text: "p0rn", background: 1 },
            caption: "",
            audience: { _tag: "contacts", except: [] },
            hours: 24,
            keepOnProfile: false,
            allowSaving: true,
          }),
          client["stories.reply"]({
            storyId: "st_00000000-0000-0000-0000-000000000000" as never,
            body: "x",
            clientId: "client-story",
          }),
        ])
          expect(yield* Effect.flip(post as Effect.Effect<unknown, unknown>)).toMatchObject({
            _tag: "Forbidden",
            code: "agree-first",
          })

        const stale = yield* Effect.flip(server["server.agree"]({ version: "1.2", oldEnough: true }))
        expect(stale).toMatchObject({ _tag: "Invalid", code: "policies-changed" })
        expect((yield* server["server.mine"]({})).agreed).toBe(false)

        expect((yield* server["server.agree"]({ version: "1.3", oldEnough: true })).agreed).toBe(true)
        // Agreeing twice (two devices) is the same.
        yield* server["server.agree"]({ version: "1.3", oldEnough: true })
        expect((yield* client["messages.send"](hello(room.conversationId))).body).toBe("Hello")
      }),
    ),
  )

  it.effect("a Bot posts as itself and isn't asked, whatever its owner agreed to", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const groups = yield* GroupService
      const { group, room } = yield* groups.create(w.owner.id, "Team", "general", [])
      yield* groups.addBot(w.owner.id, group.id, w.bot.id)
      yield* makeAdmin(group.id, w.bot.id)
      yield* send(w.owner.id, w.chat.id, "say hello there")
      yield* until(
        () => w.fake.starts().length,
        (c) => c === 1,
      )
      const said = yield* tool(w.token, yield* t3Of(w.fake.starts()[0]!.turnId), "messages_send", {
        conversationId: room.conversationId,
        body: "Hello from a Bot",
        clientId: "bot-hello-1",
        threadRootId: null,
        alsoSentToRoom: false,
      })
      expect(said.text).not.toContain("agree")
      expect(said.isError, said.text).toBe(false)
    }),
  )
})

it.layer(serverWith(null), { timeout: 60_000 })("a server whose owner said nothing", (it) => {
  it.effect("has no pages, asks for nothing and isn't safe", () =>
    Effect.scoped(
      Effect.gen(function* () {
        expect((yield* get("/api/policies/privacy")).status).toBe(404)
        const info = Schema.decodeUnknownSync(ServerInfo)((yield* get("/api/info")).body)
        expect(info).toMatchObject({ operator: null, contact: null, policiesVersion: null, safety: false })
        const made = yield* signUp()
        expect(made).toMatchObject({ status: 200, rows: [] })
        const server = yield* agents(made.json.token)
        expect(yield* server["server.mine"]({})).toEqual({ ...OPEN_MY_SERVER })
        yield* server["server.agree"]({ version: "1.1", oldEnough: true })
        expect((yield* signUp({ agreed: { version: "1.1", oldEnough: true } })).status).toBe(200)
      }),
    ),
  )
})
