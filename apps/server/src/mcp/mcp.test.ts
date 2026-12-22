import { it } from "@effect/vitest"
import { NawahRpcs, type BotId, type TurnEvent, type TurnId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { botWorld, makeConnector, until, waitFor } from "../../test/bots.ts"
import { groupWith, makeAdmin, person, send, TestApp } from "../../test/support.ts"
import { ConnectorService } from "../connectors/ConnectorService.ts"
import { BotService } from "../bots/BotService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { RoleService } from "../groups/RoleService.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { PinService } from "../messages/PinService.ts"
import { MediaService } from "../media/MediaService.ts"
import { StickerService } from "../stickers/StickerService.ts"
import { asMember } from "../util.ts"
import { authenticate, handleMcp } from "./mcp.ts"
import { BOT_ENDPOINTS, BOT_TOOL_GROUPS, botTools } from "./tools.ts"

/** A Bot in a Group room with its owner and ben, and a turn `askedBy` started, running in T3 thread `t3`. */
const worldAsked = (askedBy: "ben" | "owner") =>
  Effect.gen(function* () {
    const w = yield* botWorld()
    const groups = yield* GroupService
    const sql = yield* SqlClient.SqlClient
    const ben = yield* person("ben")
    const { group, room } = yield* groups.create(w.owner.id, "Team", "general", [ben.id])
    yield* groups.addBot(w.owner.id, group.id, w.bot.id)
    // A chat the Bot is not in.
    const { room: secret } = yield* groups.create(w.owner.id, "Private", "secret", [ben.id])
    const asker = askedBy === "ben" ? ben.id : w.owner.id
    const trigger = yield* send(asker, room.conversationId, `@${w.bot.handle} who is here?`)
    yield* until(
      () => w.fake.starts().length,
      (n) => n === 1,
    )
    const [row] = yield* waitFor(
      sql<{ t3ThreadId: string | null }>`SELECT t3_thread_id FROM bot_turns WHERE bot_id = ${w.bot.id}`,
      (rows) => rows[0]?.t3ThreadId != null,
    )
    return { ...w, ben, group, room, secret, trigger, t3: row!.t3ThreadId! }
  })
const world = worldAsked("ben")
const ownerWorld = worldAsked("owner")

let ids = 0
/** One JSON-RPC message, as the route answers it: null for a refused token. */
const rpc = (token: string, t3: string | null, method: string, params?: Record<string, unknown>) =>
  Effect.gen(function* () {
    const auth = yield* authenticate(token, t3, false)
    if (!auth) return null
    return (yield* handleMcp(auth.thread, { jsonrpc: "2.0", id: ++ids, method, params })) as {
      result?: { tools?: Array<{ name: string }>; content?: Array<{ text: string }>; isError?: boolean }
      error?: { code: number }
    }
  })

const call = (token: string, t3: string, name: string, args: Record<string, unknown> = {}) =>
  Effect.map(rpc(token, t3, "tools/call", { name, arguments: args }), (r) => {
    const text = r?.result?.content?.[0]?.text ?? ""
    return { isError: r?.result?.isError === true, text, json: () => JSON.parse(text) as unknown }
  })

/** A `user` level's cap leaves out the `admin` tool group; these tests are about Group roles, so open it. */
const allowAdminTools = (botId: string) =>
  Effect.flatMap(
    Effect.service(SqlClient.SqlClient),
    (sql) => sql`
      UPDATE bots SET level_caps = jsonb_set(level_caps, '{user,tools}', '["read","send","threads","content","admin"]')
      WHERE id = ${botId}`,
  )

it.layer(TestApp, { timeout: 120_000 })("Bot MCP", (it) => {
  it.effect("every listed endpoint exists, with an object schema; private ones are not listed", () =>
    Effect.sync(() => {
      for (const tag of Object.keys(BOT_ENDPOINTS)) expect(NawahRpcs.requests.has(tag)).toBe(true)
      const names = botTools().map((t) => t.name)
      expect(names).toContain("messages_send")
      for (const tool of ["polls_vote", "polls_close", "todos_mark"]) expect(names).toContain(tool)
      expect(botTools().find((t) => t.name === "messages_send")!.description).toContain("content")
      // The schema a Bot reads for `content` offers every kind, and media by upload or URL.
      expect(JSON.stringify(botTools().find((t) => t.name === "messages_send")!.inputSchema)).toContain("location")
      for (const t of botTools()) expect(t.inputSchema).toMatchObject({ type: "object" })
      for (const hidden of [
        "me_changePassword",
        "me_sessions",
        "connectors_createLink",
        "bots_delete",
        "approvals_decide",
      ])
        expect(names).not.toContain(hidden)
    }),
  )

  it.effect("a Bot thread lists the tools and knows where its turn is", () =>
    Effect.gen(function* () {
      const w = yield* world
      const init = yield* rpc(w.token, w.t3, "initialize", { protocolVersion: "2025-06-18" })
      expect(init?.result).toMatchObject({ protocolVersion: "2025-06-18", serverInfo: { name: "nawah" } })
      const list = yield* rpc(w.token, w.t3, "tools/list")
      expect(list?.result?.tools?.map((t) => t.name)).toEqual(
        expect.arrayContaining(["nawah_context", "groups_members"]),
      )
      const ctx = yield* call(w.token, w.t3, "nawah_context")
      expect(ctx.json()).toMatchObject({
        you: { botId: w.bot.id, handle: w.bot.handle },
        ownerId: w.owner.id,
        conversationId: w.room.conversationId,
        triggerMessageId: w.trigger.id,
      })
    }),
  )

  it.effect("the Bot reads and writes the chats it is in, as itself", () =>
    Effect.gen(function* () {
      const w = yield* ownerWorld
      const members = yield* call(w.token, w.t3, "groups_members", { groupId: w.group.id })
      expect(members.isError).toBe(false)
      expect(members.text).toContain(w.ben.id)
      const history = yield* call(w.token, w.t3, "messages_list", {
        conversationId: w.room.conversationId,
        beforeSeq: null,
        limit: 20,
      })
      expect(history.text).toContain("who is here?")
      const sent = yield* call(w.token, w.t3, "messages_send", {
        conversationId: w.room.conversationId,
        body: "Ann and Ben are here.",
        clientId: "mcp-test-0001",
        threadRootId: null,
        alsoSentToRoom: false,
      })
      expect(sent.isError).toBe(false)
      expect(sent.json()).toMatchObject({ authorId: w.bot.id, body: "Ann and Ben are here." })
      const home = yield* call(w.token, w.t3, "home_list")
      expect(home.isError).toBe(false)
    }),
  )

  it.effect("the Bot sends and reacts with a sticker it can see, and never makes packs", () =>
    Effect.gen(function* () {
      const w = yield* ownerWorld
      const stickers = yield* StickerService
      const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
      const file = yield* (yield* MediaService).upload(w.owner.id, "image/png", png, { name: "f" })
      const make = (groupId: typeof w.group.id | null) =>
        Effect.gen(function* () {
          const pack = yield* stickers.createPack(w.owner.id, "P", "private", groupId)
          return yield* stickers.add(w.owner.id, pack.id, file.id, { name: "wave", tags: ["👋"], soundMediaId: null })
        })
      const [shared, hidden] = [yield* make(w.group.id), yield* make(null)]
      const sendIt = (stickerId: string, clientId: string) =>
        call(w.token, w.t3, "messages_send", {
          conversationId: w.room.conversationId,
          body: "👋",
          clientId,
          threadRootId: null,
          alsoSentToRoom: false,
          stickers: [{ stickerId, start: 0, end: 2 }],
        })
      const sent = yield* sendIt(shared.id, "mcp-sticker-1")
      expect(sent.json()).toMatchObject({ authorId: w.bot.id, stickers: [{ sticker: { id: shared.id } }] })
      const refused = yield* sendIt(hidden.id, "mcp-sticker-2")
      expect([refused.isError, refused.text]).toEqual([true, "Forbidden: You can't use this sticker"])
      const reacted = yield* call(w.token, w.t3, "messages_react", {
        messageId: w.trigger.id,
        emoji: "👋",
        on: true,
        stickerId: shared.id,
      })
      expect(reacted.json()).toMatchObject({ reactions: [{ emoji: "👋", sticker: { id: shared.id } }] })
      expect(botTools().filter((t) => t.name.startsWith("stickers"))).toEqual([])
    }),
  )

  it.effect("a Bot never sees a chat it is not in, even when its owner asks", () =>
    Effect.gen(function* () {
      const w = yield* ownerWorld
      const read = yield* call(w.token, w.t3, "messages_list", {
        conversationId: w.secret.conversationId,
        beforeSeq: null,
        limit: 20,
      })
      expect(read).toMatchObject({ isError: true })
      expect(read.text).toMatch(/Forbidden/)
      const post = yield* call(w.token, w.t3, "messages_send", {
        conversationId: w.secret.conversationId,
        body: "hi",
        clientId: "mcp-test-0002",
        threadRootId: null,
        alsoSentToRoom: false,
      })
      expect(post.isError).toBe(true)
    }),
  )

  it.effect("during a guest turn the Bot's tools cannot read or write the conversation it was summoned in", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const sql = yield* SqlClient.SqlClient
      yield* (yield* BotService).update(w.owner.id, w.bot.id, {
        displayName: w.bot.displayName,
        replyIn: w.bot.replyIn,
        runtimeMode: w.bot.runtimeMode,
        model: w.bot.model,
        guestAccess: "everyone",
      })
      const { people, rooms } = yield* groupWith(["cat", "dan"])
      const cid = rooms[0]!.conversationId
      yield* send(people[0]!.id, cid, `@${w.bot.handle} hello`)
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 1,
      )
      const [row] = yield* waitFor(
        sql<{ t3ThreadId: string | null }>`SELECT t3_thread_id FROM bot_turns WHERE bot_id = ${w.bot.id}`,
        (rows) => rows[0]?.t3ThreadId != null,
      )
      const t3 = row!.t3ThreadId!
      const read = yield* call(w.token, t3, "messages_list", { conversationId: cid, beforeSeq: null, limit: 20 })
      expect(read).toMatchObject({ isError: true })
      expect(read.text).toMatch(/Forbidden/)
      const get = yield* call(w.token, t3, "conversations_get", { conversationId: cid })
      expect(get).toMatchObject({ isError: true })
      expect(get.text).toMatch(/Forbidden/)
      const post = yield* call(w.token, t3, "messages_send", {
        conversationId: cid,
        body: "hi",
        clientId: "mcp-guest-0001",
        threadRootId: null,
        alsoSentToRoom: false,
      })
      expect(post.isError).toBe(true)
    }),
  )

  it.effect("tools fit the turn: no Group tools in the bot-chat, admin ones only for an admin Bot", () =>
    Effect.gen(function* () {
      const w = yield* botWorld()
      const sql = yield* SqlClient.SqlClient
      yield* send(w.owner.id, w.chat.id, "hello")
      const [row] = yield* waitFor(
        sql<{ t3ThreadId: string | null }>`SELECT t3_thread_id FROM bot_turns WHERE bot_id = ${w.bot.id}`,
        (rows) => rows[0]?.t3ThreadId != null,
      )
      const names = (t3: string) =>
        Effect.map(rpc(w.token, t3, "tools/list"), (r) => r?.result?.tools?.map((t) => t.name) ?? [])
      const dm = yield* names(row!.t3ThreadId!)
      expect(dm).toEqual(expect.arrayContaining(["nawah_context", "messages_send", "home_list"]))
      expect(dm.filter((n) => n.startsWith("groups_"))).toEqual([])
      const call0 = yield* call(w.token, row!.t3ThreadId!, "groups_members", { groupId: "g-any" })
      expect(call0).toMatchObject({ isError: true })
      expect(call0.text).toMatch(/not in a Group/)

      // In a Group as a plain member: member tools only; someone else asked, so no home_list.
      const g = yield* world
      yield* allowAdminTools(g.bot.id)
      const member = yield* Effect.map(rpc(g.token, g.t3, "tools/list"), (r) => r?.result?.tools?.map((t) => t.name))
      expect(member).toEqual(expect.arrayContaining(["groups_get", "groups_members", "groups_createInvite"]))
      for (const admin of ["groups_update", "groups_createRoom", "groups_removeMember", "home_list"])
        expect(member).not.toContain(admin)
      yield* makeAdmin(g.group.id, g.bot.id)
      const admin = yield* Effect.map(rpc(g.token, g.t3, "tools/list"), (r) => r?.result?.tools?.map((t) => t.name))
      expect(admin).toEqual(expect.arrayContaining(["groups_update", "groups_createRoom", "groups_removeMember"]))
    }),
  )

  it.effect("every tool is in exactly one group, and a user's turn gets read and send only", () =>
    Effect.gen(function* () {
      expect(Object.keys(BOT_TOOL_GROUPS).sort()).toEqual(Object.keys(BOT_ENDPOINTS).sort())
      const w = yield* world
      const names = yield* Effect.map(
        rpc(w.token, w.t3, "tools/list"),
        (r) => r?.result?.tools?.map((t) => t.name) ?? [],
      )
      expect(names).toContain("messages_send")
      expect(names).toContain("groups_get")
      for (const outside of [
        "threads_close",
        "threads_rename",
        "polls_vote",
        "todos_mark",
        "groups_createInvite",
        "groups_update",
      ])
        expect(names).not.toContain(outside)
      const refused = yield* call(w.token, w.t3, "threads_close", { rootMessageId: w.trigger.id })
      expect(refused).toMatchObject({ isError: true, text: "threads_close is not allowed for this turn." })
      // The owner's turns have every group.
      const o = yield* ownerWorld
      const all = yield* Effect.map(rpc(o.token, o.t3, "tools/list"), (r) => r?.result?.tools?.map((t) => t.name) ?? [])
      expect(all).toContain("threads_close")
      expect(all).toContain("polls_vote")
    }),
  )

  it.effect("admin actions need an admin Bot", () =>
    Effect.gen(function* () {
      const w = yield* world
      yield* allowAdminTools(w.bot.id)
      const rename = () => call(w.token, w.t3, "groups_update", { groupId: w.group.id, name: "Renamed by Bot" })
      const denied = yield* rename()
      expect(denied.isError).toBe(true)
      expect(denied.text).toMatch(/Only admins/)
      yield* makeAdmin(w.group.id, w.bot.id)
      const allowed = yield* rename()
      expect(allowed.isError).toBe(false)
      expect(allowed.json()).toMatchObject({ name: "Renamed by Bot" })
    }),
  )

  it.effect("admin tools follow the Bot's flags, not its role label", () =>
    Effect.gen(function* () {
      const w = yield* world
      const roles = yield* RoleService
      yield* allowAdminTools(w.bot.id)
      const role = yield* roles.create(w.owner.id, w.group.id, {
        name: "Remover",
        color: null,
        permissions: ["RemoveMembers"],
        mentionable: false,
        hoist: false,
      })
      yield* roles.assign(w.owner.id, w.group.id, asMember(w.bot.id), role.id, true)
      const names = yield* Effect.map(
        rpc(w.token, w.t3, "tools/list"),
        (r) => r?.result?.tools?.map((t) => t.name) ?? [],
      )
      expect(names).toContain("groups_removeMember")
      for (const other of ["groups_update", "groups_ban", "groups_createRoom", "roles_assign"])
        expect(names).not.toContain(other)
      const denied = yield* call(w.token, w.t3, "groups_update", { groupId: w.group.id, name: "x" })
      expect(denied).toMatchObject({ isError: true })
    }),
  )

  it.effect("on a turn someone else started, role, ban and remove tools also need the asker to hold the flag", () =>
    Effect.gen(function* () {
      const w = yield* world
      const sql = yield* SqlClient.SqlClient
      const groups = yield* GroupService
      yield* allowAdminTools(w.bot.id)
      yield* makeAdmin(w.group.id, w.bot.id)
      const cat = yield* person("cat")
      yield* groups.join(cat.id, (yield* groups.createInvite(w.owner.id, w.group.id, 3_600_000, null)).code)
      const [admin] = yield* sql<{
        id: string
      }>`SELECT id FROM group_roles WHERE group_id = ${w.group.id} AND position = 1`
      const attempts = [
        ["groups_removeMember", { groupId: w.group.id, memberId: cat.id }],
        ["groups_ban", { groupId: w.group.id, memberId: cat.id, reason: null }],
        ["groups_unban", { groupId: w.group.id, memberId: cat.id }],
        ["roles_assign", { groupId: w.group.id, memberId: cat.id, roleId: admin!.id }],
        ["roles_unassign", { groupId: w.group.id, memberId: cat.id, roleId: admin!.id }],
      ] as const
      // ben is a plain member: the Bot may, but ben asked.
      for (const [tool, args] of attempts) {
        const r = yield* call(w.token, w.t3, tool, args)
        expect(r, tool).toMatchObject({ isError: true })
        expect(r.text, tool).toMatch(/the person who asked/i)
      }
      const members = yield* sql<{
        n: number
      }>`SELECT count(*)::int AS n FROM group_members WHERE group_id = ${w.group.id}`
      expect(members[0]!.n).toBe(4)
      // Once ben is an admin above cat, the same call goes through.
      yield* makeAdmin(w.group.id, w.ben.id)
      const ok = yield* call(w.token, w.t3, "groups_removeMember", { groupId: w.group.id, memberId: cat.id })
      expect(ok.isError).toBe(false)
      // The owner's own turn is not asked about anyone else.
      const o = yield* ownerWorld
      yield* makeAdmin(o.group.id, o.bot.id)
      const dan = yield* person("dan")
      yield* groups.join(dan.id, (yield* groups.createInvite(o.owner.id, o.group.id, 3_600_000, null)).code)
      const own = yield* call(o.token, o.t3, "groups_removeMember", { groupId: o.group.id, memberId: dan.id })
      expect(own.isError).toBe(false)
    }),
  )

  it.effect("a turn someone else started stays in its conversation and Group", () =>
    Effect.gen(function* () {
      const w = yield* world
      const refused = /someone other than your owner/
      // The owner's bot-chat: the Bot is in it, but ben must not get it read out.
      const ownerChat = yield* call(w.token, w.t3, "messages_list", {
        conversationId: w.chat.id,
        beforeSeq: null,
        limit: 20,
      })
      expect(ownerChat).toMatchObject({ isError: true })
      expect(ownerChat.text).toMatch(refused)
      expect((yield* call(w.token, w.t3, "home_list")).text).toMatch(refused)
      const post = yield* call(w.token, w.t3, "messages_send", {
        conversationId: w.chat.id,
        body: "leak",
        clientId: "mcp-test-0003",
        threadRootId: null,
        alsoSentToRoom: false,
      })
      expect(post.text).toMatch(refused)
      // Inside: the calling room, and its Group.
      expect((yield* call(w.token, w.t3, "groups_members", { groupId: w.group.id })).isError).toBe(false)
      const here = yield* call(w.token, w.t3, "messages_react", { messageId: w.trigger.id, emoji: "👍", on: true })
      expect(here.isError).toBe(false)
      expect((yield* call(w.token, w.t3, "nawah_context")).json()).toMatchObject({ onlyThisConversation: true })
      // The owner asking is not limited: the same read of their bot-chat works.
      const o = yield* ownerWorld
      const read = yield* call(o.token, o.t3, "messages_list", {
        conversationId: o.chat.id,
        beforeSeq: null,
        limit: 20,
      })
      expect(read.isError).toBe(false)
    }),
  )

  it.effect("only plain text can be edited or deleted, and sends are rate-limited", () =>
    Effect.gen(function* () {
      const w = yield* ownerWorld
      const sql = yield* SqlClient.SqlClient
      const [reply] = yield* sql<{ id: string }>`
        SELECT id FROM messages WHERE author_id = ${w.bot.id} AND kind = 'bot-reply' LIMIT 1`
      const edit = yield* call(w.token, w.t3, "messages_edit", { messageId: reply!.id, body: "changed" })
      expect(edit.text).toMatch(/Only plain text/)
      expect((yield* call(w.token, w.t3, "messages_delete", { messageId: reply!.id })).text).toMatch(/Only plain text/)
      const send = (i: number) =>
        call(w.token, w.t3, "messages_send", {
          conversationId: w.room.conversationId,
          body: `n${i}`,
          clientId: `mcp-rate-${i.toString().padStart(4, "0")}`,
          threadRootId: null,
          alsoSentToRoom: false,
        })
      const first = yield* send(0)
      const mine = (first.json() as { id: string }).id
      expect((yield* call(w.token, w.t3, "messages_edit", { messageId: mine, body: "edited" })).isError).toBe(false)
      for (let i = 1; i < 20; i++) expect((yield* send(i)).isError).toBe(false)
      expect((yield* send(20)).text).toMatch(/RateLimited/)
    }),
  )

  it.effect("a new turn in a reused T3 thread can act before Nawah has its start result", () =>
    Effect.gen(function* () {
      const w = yield* ownerWorld
      const sql = yield* SqlClient.SqlClient
      yield* w.fake.emit(w.bot.id as BotId, (turnId: TurnId): TurnEvent => ({ _tag: "Completed", turnId, text: "ok" }))
      yield* waitFor(
        sql<{ state: string }>`SELECT state FROM bot_turns WHERE bot_id = ${w.bot.id}`,
        (rows) => rows[0]?.state === "completed",
      )
      // The next start is never answered: its turn stays `starting` with no T3 thread recorded.
      w.fake.config.answerStart = false
      yield* send(w.owner.id, w.room.conversationId, `@${w.bot.handle} again`, { threadRootId: w.trigger.id })
      yield* until(
        () => w.fake.starts().length,
        (n) => n === 2,
      )
      expect(w.fake.starts()[1]!.t3ThreadId).toBe(w.t3)
      const ok = yield* call(w.token, w.t3, "groups_members", { groupId: w.group.id })
      expect(ok.isError).toBe(false)
    }),
  )

  it.effect("a thread that is not a Bot's is answered at once, without waiting", () =>
    Effect.gen(function* () {
      const w = yield* world
      const started = Date.now()
      expect(yield* authenticate(w.token, "t3-someone-elses", true)).toEqual({ thread: null })
      expect(Date.now() - started).toBeLessThan(1_000)
    }),
  )

  it.effect("bad arguments and unknown tools are tool errors", () =>
    Effect.gen(function* () {
      const w = yield* world
      const bad = yield* call(w.token, w.t3, "messages_list", { conversationId: w.room.conversationId, limit: 0 })
      expect(bad).toMatchObject({ isError: true })
      expect(bad.text).toMatch(/Invalid arguments/)
      expect(yield* call(w.token, w.t3, "me_changePassword", { current: "x", next: "y" })).toMatchObject({
        isError: true,
        text: "Unknown tool me_changePassword",
      })
    }),
  )

  it.effect("another person's computer, a revoked or unknown token, or any other thread gets nothing", () =>
    Effect.gen(function* () {
      const w = yield* world
      const connectors = yield* ConnectorService
      // Someone else's computer naming this Bot's thread is not this Bot.
      const mallory = yield* person("mallory")
      const other = yield* makeConnector(mallory)
      expect((yield* rpc(other.token, w.t3, "tools/list"))?.result?.tools).toEqual([])
      expect(yield* call(other.token, w.t3, "messages_send", { body: "x" })).toMatchObject({ isError: true })
      // A second computer of the same owner does not run this Bot either.
      const second = yield* makeConnector(w.owner)
      expect((yield* rpc(second.token, w.t3, "tools/list"))?.result?.tools).toEqual([])
      // Not a Bot's thread, or no thread.
      expect((yield* rpc(w.token, "t3-not-a-bot", "tools/list"))?.result?.tools).toEqual([])
      expect((yield* rpc(w.token, null, "tools/list"))?.result?.tools).toEqual([])
      // Unknown and revoked tokens are refused outright.
      expect(yield* rpc("nope", w.t3, "tools/list")).toBeNull()
      yield* connectors.revoke(w.owner.id, w.connectorId)
      expect(yield* rpc(w.token, w.t3, "tools/list")).toBeNull()
    }),
  )

  it.effect("a finished turn's thread can no longer act", () =>
    Effect.gen(function* () {
      const w = yield* world
      const done = (turnId: TurnId): TurnEvent => ({ _tag: "Completed", turnId, text: "Ann and Ben." })
      yield* w.fake.emit(w.bot.id as BotId, done)
      const sql = yield* SqlClient.SqlClient
      yield* waitFor(
        sql<{ state: string }>`SELECT state FROM bot_turns WHERE bot_id = ${w.bot.id}`,
        (rows) => rows[0]?.state === "completed",
      )
      const after = yield* call(w.token, w.t3, "groups_members", { groupId: w.group.id })
      expect(after).toMatchObject({ isError: true })
      expect(after.text).toMatch(/only while Nawah runs a turn/)
    }),
  )

  it.effect("pin_message and unpin_message: listed as their own tools, acting as the Bot with its rights", () =>
    Effect.gen(function* () {
      const w = yield* ownerWorld
      const roles = yield* RoleService
      const pins = yield* PinService
      const inbox = yield* InboxService
      const names = botTools().map((t) => t.name)
      expect(names).toEqual(expect.arrayContaining(["pin_message", "unpin_message"]))
      expect(names).not.toContain("messages_pin")
      const schema = (n: string) =>
        botTools().find((t) => t.name === n)!.inputSchema as { required: Array<string>; properties: object }
      expect(schema("pin_message").required).toEqual(["messageId"])
      expect(Object.keys(schema("pin_message").properties).sort()).toEqual(["messageId", "notify"])
      expect(Object.keys(schema("unpin_message").properties)).toEqual(["messageId"])

      const m = yield* send(w.ben.id, w.room.conversationId, "the build is green")
      // Without PinMessages the Bot is Forbidden, whoever asked.
      const denied = yield* call(w.token, w.t3, "pin_message", { messageId: m.id })
      expect(denied).toMatchObject({ isError: true })
      expect(denied.text).toMatch(/Forbidden/)

      const role = yield* roles.create(w.owner.id, w.group.id, {
        name: "Pinners",
        color: null,
        permissions: ["PinMessages"],
        mentionable: false,
        hoist: false,
      })
      yield* roles.assign(w.owner.id, w.group.id, asMember(w.bot.id), role.id, true)
      const pinned = yield* call(w.token, w.t3, "pin_message", { messageId: m.id, notify: true })
      expect(pinned.isError).toBe(false)
      expect(pinned.json()).toMatchObject([{ message: { id: m.id }, pinnedBy: w.bot.id, onlyForMe: false }])
      expect((yield* pins.pinned(w.owner.id, w.room.conversationId, null)).map((p) => p.message.id)).toEqual([m.id])
      // The Bot notified the members: ben and the owner each got one, the Bot none.
      for (const who of [w.ben, w.owner])
        expect((yield* inbox.list(who.id, null, 20)).filter((i) => i.pin)).toMatchObject([
          { messageId: m.id, actorId: w.bot.id },
        ])
      const quiet = yield* send(w.ben.id, w.room.conversationId, "quiet one")
      yield* call(w.token, w.t3, "pin_message", { messageId: quiet.id })
      expect((yield* inbox.list(w.ben.id, null, 20)).filter((i) => i.pin)).toHaveLength(1)

      const gone = yield* call(w.token, w.t3, "unpin_message", { messageId: m.id })
      expect(gone.isError).toBe(false)
      expect((yield* pins.pinned(w.owner.id, w.room.conversationId, null)).map((p) => p.message.id)).toEqual([quiet.id])
      expect((yield* call(w.token, w.t3, "pin_message", { notify: true })).isError).toBe(true)
    }),
  )

  it.effect("on a turn someone else started, the pin tools stay in the conversation that called the Bot", () =>
    Effect.gen(function* () {
      const w = yield* world
      const elsewhere = yield* send(w.owner.id, w.secret.conversationId, "private note")
      const refused = yield* call(w.token, w.t3, "pin_message", { messageId: elsewhere.id })
      expect(refused).toMatchObject({ isError: true })
      expect(refused.text).toMatch(/someone other than your owner/)
      expect((yield* call(w.token, w.t3, "unpin_message", { messageId: elsewhere.id })).text).toMatch(
        /someone other than your owner/,
      )
    }),
  )
})
