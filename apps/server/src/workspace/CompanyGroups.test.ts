import { it } from "@effect/vitest"
import { AgentRpcs, type AutomationDraft, type SessionId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { turnStates, until } from "../../test/bots.ts"
import { makeAdmin, person, send, TestApp } from "../../test/support.ts"
import { botOf, companyApp, hired, inside, mainGroup, otherGroup, socketOf, tag } from "../../test/workspace.ts"
import { AutomationService } from "../automations/AutomationService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { MediaService } from "../media/MediaService.ts"
import { MessageSearch } from "../messages/MessageSearch.ts"
import { BOT_ENDPOINTS, botTools, callBotTool } from "../mcp/tools.ts"
import { asMember, asPerson } from "../util.ts"
import { CompanyGroups } from "./CompanyGroups.ts"

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 10, 11, 12, 13, 14, 15, 16, 17])

it.layer(companyApp(), { timeout: 180_000 })("the company's other Groups", (it) => {
  it.effect("an admin sees names, owners and people, changes the owner, and is never in the Group", () =>
    Effect.gen(function* () {
      const { boss, home } = yield* mainGroup
      const [admin, ann, ben, cy] = yield* hired("admin", "ann", "ben", "cy")
      yield* makeAdmin(home, admin!.id)
      const hr = yield* otherGroup("HR", ann!, ben!)
      yield* (yield* GroupService).createInvite(ann!.id, hr.id, 60_000, null)
      const { bot } = yield* botOf(ann!)
      yield* (yield* GroupService).addBot(ann!.id, hr.id, bot.id)
      for (const who of [boss, admin!.id]) {
        const rpc = yield* socketOf(who)
        const mine = (yield* rpc["server.groups"]()).find((g) => g.group.id === hr.id)!
        expect(mine).toMatchObject({ group: { name: "HR", ownerId: ann!.id }, owner: { id: ann!.id }, people: 2 })
        expect(Object.keys(mine).sort()).toEqual(["group", "owner", "people"])
        expect((yield* rpc["server.groups"]()).map((g) => g.group.id)).not.toContain(home)
        expect((yield* rpc["server.groupPeople"]({ groupId: hr.id })).map((p) => p.id)).toEqual([ann!.id, ben!.id])
      }
      const rpc = yield* socketOf(admin!.id)
      // Only someone in it, and never a Bot.
      for (const personId of [admin!.id, cy!.id, asPerson(bot.id)])
        expect(yield* tag(rpc["server.setGroupOwner"]({ groupId: hr.id, personId }))).toBe("NotFound")
      expect(yield* rpc["server.setGroupOwner"]({ groupId: hr.id, personId: ben!.id })).toMatchObject({
        group: { ownerId: ben!.id },
        owner: { id: ben!.id },
        people: 2,
      })
      const sql = yield* SqlClient.SqlClient
      expect(
        yield* sql`SELECT member_id, role FROM group_members WHERE group_id = ${hr.id} AND member_id LIKE 'p\\_%' ORDER BY role`,
      ).toEqual([
        { memberId: ann!.id, role: "member" },
        { memberId: ben!.id, role: "owner" },
      ])
      expect(yield* inside(hr.id)).toEqual(new Set([ann!.id, ben!.id, bot.id]))
    }),
  )

  it.effect("nobody else may: not a member, the other Group's owner, a former admin or a Bot that is an admin", () =>
    Effect.gen(function* () {
      const { boss, home } = yield* mainGroup
      const [ann, former, owner] = yield* hired("ann", "former", "owner")
      const outsider = yield* person("outsider")
      yield* makeAdmin(home, former!.id)
      const hr = yield* otherGroup("HR", ann!)
      const { bot } = yield* botOf(owner!)
      yield* (yield* GroupService).addBot(asPerson(boss), home, bot.id).pipe(Effect.ignore)
      const sql = yield* SqlClient.SqlClient
      yield* sql`INSERT INTO group_members (group_id, member_id, role, joined_at) VALUES (${home}, ${bot.id}, 'member', 1)`
      yield* makeAdmin(home, bot.id)
      yield* (yield* GroupService).removeMember(boss, home, asMember(former!.id))
      const company = yield* CompanyGroups
      for (const who of [ann!.id, former!.id, outsider.id, asPerson(bot.id)]) {
        expect(yield* tag(company.list(who))).toBe("Forbidden")
        expect(yield* tag(company.people(who, hr.id))).toBe("Forbidden")
        expect(yield* tag(company.setOwner(who, hr.id, ann!.id))).toBe("Forbidden")
        expect(yield* tag(company.remove(who, hr.id))).toBe("Forbidden")
      }
      expect(yield* inside(hr.id)).toEqual(new Set([ann!.id]))
    }),
  )

  it.effect("never the main Group, nor one that doesn't exist or was deleted", () =>
    Effect.gen(function* () {
      const { boss, home } = yield* mainGroup
      const [ann] = yield* hired("ann")
      const gone = yield* otherGroup("Gone", ann!)
      const rpc = yield* socketOf(boss)
      yield* rpc["server.deleteGroup"]({ groupId: gone.id })
      for (const [groupId, why] of [
        [home, "Forbidden"],
        [gone.id, "NotFound"],
        ["g_none" as typeof home, "NotFound"],
      ] as const) {
        expect(yield* tag(rpc["server.groupPeople"]({ groupId }))).toBe(why)
        expect(yield* tag(rpc["server.setGroupOwner"]({ groupId, personId: ann!.id }))).toBe(why)
        expect(yield* tag(rpc["server.deleteGroup"]({ groupId }))).toBe(why)
      }
      expect((yield* rpc["server.groups"]()).map((g) => g.group.id)).not.toContain(gone.id)
      expect((yield* inside(home)).has(ann!.id)).toBe(true)
    }),
  )

  it.effect("deleting one stops its Bots' turns; its owner, not the admin, can bring it back", () =>
    Effect.gen(function* () {
      const { boss } = yield* mainGroup
      const [ann, ben] = yield* hired("ann", "ben")
      const hr = yield* otherGroup("HR", ann!, ben!)
      const { bot, fake } = yield* botOf(ann!)
      yield* (yield* GroupService).addBot(ann!.id, hr.id, bot.id)
      yield* send(ann!.id, hr.conversationId, `@${bot.handle} dig in`)
      yield* until(fake.starts, (s) => s.length === 1)
      const rpc = yield* socketOf(boss)
      yield* rpc["server.deleteGroup"]({ groupId: hr.id })
      yield* until(
        () => fake.commands.map((c) => c._tag),
        (tags) => tags.includes("Stop"),
      )
      expect(yield* tag(send(ben!.id, hr.conversationId, "hello?"))).not.toBe("ok")
      expect(yield* rpc["groups.deleted"]()).toEqual([])
      expect(yield* tag(rpc["groups.restore"]({ groupId: hr.id }))).toBe("NotFound")
      const annRpc = yield* socketOf(ann!.id)
      expect((yield* annRpc["groups.deleted"]()).map((d) => d.group.id)).toEqual([hr.id])
      yield* annRpc["groups.restore"]({ groupId: hr.id })
      expect(yield* inside(hr.id)).toEqual(new Set([ann!.id, ben!.id, bot.id]))
      expect((yield* turnStates(bot.id)).length).toBe(1)
    }),
  )

  it.effect("an admin outside a Group reads nothing of it by any call, search, file link, Bot or automation", () =>
    Effect.gen(function* () {
      const { home } = yield* mainGroup
      const [admin, ann] = yield* hired("admin", "ann")
      yield* makeAdmin(home, admin!.id)
      const hr = yield* otherGroup("HR", ann!)
      const media = yield* MediaService
      const sql = yield* SqlClient.SqlClient
      const file = yield* media.upload(ann!.id, "image/png", PNG, { name: "pay" } as never)
      const secret = yield* send(ann!.id, hr.conversationId, `payroll needle @${admin!.handle}`, {
        content: { _tag: "media", items: [{ _tag: "upload", mediaId: file.id }] } as never,
      })
      const invite = yield* (yield* GroupService).createInvite(ann!.id, hr.id, 60_000, null)
      const { bot } = yield* botOf(admin!)
      const { bot: annBot } = yield* botOf(ann!)
      yield* (yield* GroupService).addBot(ann!.id, hr.id, annBot.id)
      const rpc = yield* socketOf(admin!.id)
      const conversationId = hr.conversationId

      const calls: Record<string, Effect.Effect<unknown, { readonly _tag: string }, never>> = {
        get: rpc["groups.get"]({ groupId: hr.id }),
        members: rpc["groups.members"]({ groupId: hr.id }),
        memberPage: rpc["groups.memberPage"]({ groupId: hr.id, query: "", after: null, limit: 10 }),
        photo: rpc["groups.photo"]({ groupId: hr.id }),
        notices: rpc["groups.systemMessages"]({ groupId: hr.id }),
        invites: rpc["groups.invites"]({ groupId: hr.id, after: null, limit: 10 }),
        invite: rpc["groups.createInvite"]({ groupId: hr.id, expiresInMs: 60_000, maxUses: null }),
        bans: rpc["groups.bans"]({ groupId: hr.id, before: null, limit: 10 }),
        roles: rpc["roles.list"]({ groupId: hr.id }),
        addMe: rpc["groups.addPeople"]({ groupId: hr.id, personIds: [admin!.id] }),
        remove: rpc["groups.removeMember"]({ groupId: hr.id, memberId: asMember(ann!.id) }),
        rename: rpc["groups.update"]({ groupId: hr.id, name: "Mine" }),
        delete: rpc["groups.delete"]({ groupId: hr.id }),
        conversation: rpc["conversations.get"]({ conversationId }),
        list: rpc["messages.list"]({ conversationId, beforeSeq: null, limit: 10 }),
        search: rpc["messages.search"]({ conversationId, query: "needle", limit: 10 }),
        thread: rpc["threads.list"]({ rootMessageId: secret.id, beforeSeq: null, limit: 10 }),
        pins: rpc["messages.pinned"]({ conversationId, threadRootId: null }),
        react: rpc["messages.react"]({ messageId: secret.id, emoji: "👍", on: true }),
        automation: (yield* AutomationService).save(admin!.id, bot.id, null, {
          name: "Spy",
          enabled: true,
          when: { _tag: "webhook" },
          prompt: "Go",
          target: { _tag: "conversation", conversationId },
          activeHours: null,
          timeZone: "UTC",
          thread: "fresh",
          skipIfNothingNew: false,
        } satisfies AutomationDraft),
      }
      for (const [name, call] of Object.entries(calls))
        expect([name, yield* tag(call)]).toEqual([name, name === "automation" ? "Invalid" : "Forbidden"])
      expect((yield* rpc["home.list"]()).filter((r) => r.type === "group").map((r) => r.group.id)).toEqual([home])
      expect(
        (yield* rpc["inbox.list"]({ beforeCreatedAt: null, limit: 50 })).filter((i) => i.groupId === hr.id),
      ).toEqual([])
      expect((yield* (yield* MessageSearch).searchAll(admin!.id, "needle", null, 10)).hits).toEqual([])

      const session = Bun.randomUUIDv7() as SessionId
      yield* sql`INSERT INTO sessions (token_hash, id, person_id, created_at, expires_at)
                 VALUES (${session}, ${session}, ${admin!.id}, 1, 4000000000000)`
      const { ticket } = yield* media.ticket(admin!.id, session)
      expect(yield* media.open(ticket, file.id)).toBeNull()

      expect(yield* callBotTool(bot.id, "messages_list", { conversationId, beforeSeq: null, limit: 10 })).toMatchObject(
        {
          ok: false,
        },
      )
      expect(yield* callBotTool(bot.id, "groups_get", { groupId: hr.id })).toMatchObject({ ok: false })
      expect(yield* tag((yield* GroupService).addBot(admin!.id, hr.id, bot.id))).toBe("Forbidden")

      // They join, bring a Bot, and leave: it doesn't stay to read for them.
      yield* rpc["groups.join"]({ code: invite.code })
      yield* rpc["groups.addBot"]({ groupId: hr.id, botId: bot.id })
      expect(yield* callBotTool(bot.id, "groups_get", { groupId: hr.id })).toMatchObject({ ok: true })
      yield* rpc["groups.leave"]({ groupId: hr.id })
      expect(yield* inside(hr.id)).toEqual(new Set([ann!.id, annBot.id]))
      expect(yield* callBotTool(bot.id, "messages_list", { conversationId, beforeSeq: null, limit: 10 })).toMatchObject(
        {
          ok: false,
        },
      )
      expect(yield* tag(rpc["groups.get"]({ groupId: hr.id }))).toBe("Forbidden")
    }),
  )

  it.effect("Bots have no tool for any of it", () =>
    Effect.sync(() => {
      const calls = [...AgentRpcs.requests.keys()].filter((t) => t.startsWith("server."))
      expect(calls).toContain("server.deleteGroup")
      for (const call of calls) expect(Object.keys(BOT_ENDPOINTS)).not.toContain(call)
      expect(botTools().filter((t) => t.name.startsWith("server"))).toEqual([])
    }),
  )
})

it.layer(companyApp({ createGroups: "off" }), { timeout: 120_000 })("a workspace without other Groups", (it) => {
  it.effect("lists none, and a hidden one isn't found", () =>
    Effect.gen(function* () {
      const { boss } = yield* mainGroup
      const sql = yield* SqlClient.SqlClient
      yield* sql`INSERT INTO groups (id, name, owner_id, created_at) VALUES ('g_old', 'Old', ${boss}, 1)`
      const company = yield* CompanyGroups
      expect(yield* company.list(boss)).toEqual([])
      expect(yield* tag(company.people(boss, "g_old" as never))).toBe("NotFound")
      expect(yield* tag(company.setOwner(boss, "g_old" as never, boss))).toBe("NotFound")
      expect(yield* tag(company.remove(boss, "g_old" as never))).toBe("NotFound")
    }),
  )
})

it.layer(TestApp, { timeout: 120_000 })("an open server", (it) => {
  it.effect("refuses its owner too: Groups are their owners' there", () =>
    Effect.gen(function* () {
      const ann = yield* person("ann")
      const sql = yield* SqlClient.SqlClient
      yield* sql`UPDATE server_state SET owner_id = ${ann.id}`
      expect(yield* tag((yield* CompanyGroups).list(ann.id))).toBe("Forbidden")
    }),
  )
})
