import { it } from "@effect/vitest"
import {
  type AutomationDraft,
  type ChatRef,
  type FolderDraft,
  type GroupId,
  type MediaId,
  type PersonId,
  type SessionId,
  WORKSPACE_RULES,
} from "@nawah/contracts"
import { Effect, Fiber } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { connectConnector } from "../../scripts/client.ts"
import { botStatus, fakeConnector, makeConnector, turnStates, until, waitFor } from "../../test/bots.ts"
import { baseUrl, serverFor } from "../../test/httpServer.ts"
import { flush, makeAdmin, makeTestApp, send } from "../../test/support.ts"
import { AuthService } from "../auth/AuthService.ts"
import { AutomationService } from "../automations/AutomationService.ts"
import { claimDue, schedulerRound } from "../automations/AutomationScheduler.ts"
import { BotKinds } from "../bots/BotKinds.ts"
import { BotPlaces } from "../bots/BotPlaces.ts"
import { BotService } from "../bots/BotService.ts"
import { ChannelService } from "../channels/ChannelService.ts"
import { OPEN_SETTINGS } from "../config/ownerSettings.ts"
import { ConnectionService } from "../connections/ConnectionService.ts"
import { syncBot } from "../connectors/online.ts"
import { ConnectorService } from "../connectors/ConnectorService.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { FolderService } from "../folders/FolderService.ts"
import { BanService } from "../groups/BanService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { InboxService } from "../inbox/InboxService.ts"
import { PageMetas } from "../links/PageMetas.ts"
import { liveConnector } from "../mcp/mcp.ts"
import { MediaService } from "../media/MediaService.ts"
import { MessageSearch } from "../messages/MessageSearch.ts"
import { MessageService } from "../messages/MessageService.ts"
import { PinService } from "../messages/PinService.ts"
import { PeopleService } from "../people/PeopleService.ts"
import { PersonInvites } from "../people/PersonInvites.ts"
import { BotAccess } from "../permissions/BotAccess.ts"
import { GroupPermissions } from "../permissions/GroupPermissions.ts"
import { Privacy } from "../permissions/Privacy.ts"
import { StoryService } from "../stories/StoryService.ts"
import { TemplateService } from "../templates/TemplateService.ts"
import { TemplateSharing } from "../templates/TemplateSharing.ts"
import { asMember, newId, randomToken, sha256 } from "../util.ts"

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 10, 11, 12, 13, 14, 15, 16, 17])
const FAR = 4_000_000_000_000

const tag = <A, E extends { readonly _tag: string }, R>(self: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.flip(self), (e) => e._tag)

/** People, Groups and sessions written straight to the tables: how someone signs up is another file's business. */
const makePerson = (name: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const id = newId("p") as PersonId
    const handle = `${name}_${id.slice(-8).toLowerCase().replace(/\W/g, "")}`
    yield* sql`INSERT INTO accounts (id, kind, handle, display_name, avatar_color) VALUES (${id}, 'person', ${handle}, ${name}, 'red')`
    yield* sql`INSERT INTO people (id, email, password_hash, created_at) VALUES (${id}, ${`${handle}@test.dev`}, 'x', 1)`
    yield* sql`INSERT INTO person_status (person_id) VALUES (${id})`
    return { id, handle }
  })

const session = (personId: PersonId) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const token = randomToken()
    const id = Bun.randomUUIDv7() as SessionId
    yield* sql`INSERT INTO sessions (token_hash, id, person_id, created_at, expires_at)
               VALUES (${sha256(token)}, ${id}, ${personId}, 1, ${FAR})`
    return { token, id }
  })

/** Makes this Group the workspace's (as a restart with another NAWAH_HOME_GROUP would): the others are hidden. */
const setHome = (groupId: GroupId) =>
  Effect.flatMap(Effect.service(SqlClient.SqlClient), (sql) => sql`UPDATE server_state SET home_group_id = ${groupId}`)

const makeGroup = (name: string, owner: PersonId, members: ReadonlyArray<PersonId>) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const id = newId("g") as GroupId
    yield* sql`INSERT INTO groups (id, name, owner_id, created_at) VALUES (${id}, ${name}, ${owner}, 1)`
    yield* (yield* GroupPermissions).seedRoles(id)
    for (const m of [owner, ...members])
      yield* sql`INSERT INTO group_members (group_id, member_id, role, joined_at)
                 VALUES (${id}, ${m}, ${m === owner ? "owner" : "member"}, 1)`
    yield* setHome(id)
    const room = yield* (yield* GroupService).createRoom(owner, id, "general", null, null, null)
    return { id, room }
  })

/** A workspace with an owner and two members, and an older Group ("other") the owner, `ben` and an outsider are in. */
const world = Effect.gen(function* () {
  const [owner, ben, cy, outsider] = [
    yield* makePerson("owner"),
    yield* makePerson("ben"),
    yield* makePerson("cy"),
    yield* makePerson("outsider"),
  ]
  const other = yield* makeGroup("Other", owner.id, [ben.id, outsider.id])
  const old = yield* send(owner.id, other.room.conversationId, `secret plans @${ben.handle}`)
  const home = yield* makeGroup("Acme", owner.id, [ben.id, cy.id])
  return { owner, ben, cy, outsider, home, other, old }
})

const withBot = (owner: { id: PersonId; handle: string }) =>
  Effect.gen(function* () {
    const { connectorId, token } = yield* makeConnector(owner as never)
    const fake = yield* fakeConnector(connectorId)
    const bot = yield* (yield* BotService).create(owner.id, {
      connectorId,
      t3ProjectId: "proj-1" as never,
      handle: `bot${Math.random().toString(36).slice(2, 9)}`,
      displayName: "Pony",
      replyIn: "mention",
      runtimeMode: "auto",
      model: null,
    })
    yield* syncBot(connectorId)
    return { connectorId, token, fake, bot }
  })

const folder = (include: Array<ChatRef>): FolderDraft => ({
  name: "Work",
  emoji: null,
  types: { contacts: false, nonContacts: false, groups: false, bots: false, channels: false },
  include,
  exclude: [],
  excludeRead: false,
  excludeMuted: false,
  pinned: [],
  channels: [],
})
const grp = (id: string) => ({ _tag: "Group", id }) as ChatRef

const automation = (over: Partial<AutomationDraft>): AutomationDraft => ({
  name: "Brief",
  enabled: true,
  when: { _tag: "webhook" },
  prompt: "Go",
  target: { _tag: "bot-chat" },
  activeHours: null,
  timeZone: "UTC",
  thread: "fresh",
  skipIfNothingNew: false,
  ...over,
})

const WorkspaceServer = serverFor(
  // Stories on, so a hidden Group is why its story is gone, not the switch.
  makeTestApp(PhotoStore.layerMemory, { owner: { ...OPEN_SETTINGS, rules: { ...WORKSPACE_RULES, stories: true } } }),
)

it.layer(WorkspaceServer, { timeout: 180_000 })("a workspace", (it) => {
  it.effect("nobody makes a Group, leaves, or joins another one", () =>
    Effect.gen(function* () {
      const { owner, ben, cy, home, other } = yield* world
      const groups = yield* GroupService
      expect(yield* tag(groups.create(owner.id, "Side", "general", []))).toBe("Forbidden")
      expect(yield* Effect.flip(groups.leave(ben.id, home.id))).toMatchObject({
        _tag: "Forbidden",
        message: "Ask an admin to remove you",
      })
      yield* setHome(other.id)
      const invite = yield* groups.createInvite(owner.id, other.id, 3_600_000, null)
      expect(yield* (yield* PageMetas).card(`/join/${invite.code}`)).toMatchObject({ title: "Other" })
      yield* setHome(home.id)
      expect(yield* tag(groups.join(cy.id, invite.code))).toBe("NotFound")
      expect(yield* tag(groups.previewInvite(invite.code))).toBe("NotFound")
      expect(yield* (yield* PageMetas).card(`/join/${invite.code}`)).toBeNull()
    }),
  )

  it.effect(
    "a personal invite link works for as long as its owner is in the workspace; search leaves hidden Groups out",
    () =>
      Effect.gen(function* () {
        const { owner, ben, cy, outsider, home, other } = yield* world
        const invites = yield* PersonInvites
        const card = (code: string) => Effect.flatMap(Effect.service(PageMetas), (m) => m.card(`/u/${code}`))
        const theirs = yield* invites.code(outsider.id)
        expect(yield* tag(invites.preview(cy.id, theirs))).toBe("NotFound")
        expect(yield* tag(invites.open(cy.id, theirs))).toBe("NotFound")
        expect(yield* card(theirs)).toBeNull()
        const code = yield* invites.code(ben.id)
        expect((yield* invites.open(cy.id, code)).kind).toBe("chat")
        yield* (yield* GroupService).removeMember(owner.id, home.id, asMember(ben.id))
        expect(yield* tag(invites.preview(cy.id, code))).toBe("NotFound")
        expect(yield* card(code)).toBeNull()
        const found = () =>
          Effect.flatMap(Effect.service(MessageSearch), (s) => s.searchAll(owner.id, "secret plans", null, 10))
        expect((yield* found()).hits).toEqual([])
        yield* setHome(other.id)
        expect((yield* found()).hits).toHaveLength(1)
      }),
  )

  it.effect("its people know each other, whoever added them: a Chat between them is no request", () =>
    Effect.gen(function* () {
      const { owner, ben, cy, home } = yield* world
      const sql = yield* SqlClient.SqlClient
      const conversations = yield* ConversationService
      yield* sql`UPDATE group_members SET added_by = ${owner.id} WHERE group_id = ${home.id} AND member_id <> ${owner.id}`
      for (const [from, to] of [
        [owner, ben],
        [cy, ben],
      ] as const)
        expect((yield* conversations.openChat(from.id, to.id)).request).toBeNull()
    }),
  )

  it.effect("another Group is hidden everywhere, and all of it comes back", () =>
    Effect.gen(function* () {
      const { owner, ben, home, other, old } = yield* world
      const sql = yield* SqlClient.SqlClient
      const conversations = yield* ConversationService
      const messages = yield* MessageService
      const permissions = yield* GroupPermissions
      const folders = yield* FolderService
      const media = yield* MediaService
      const stories = yield* StoryService
      const c = other.room.conversationId

      // While it is shown: a folder with it, a photo, a story and a Connection in it.
      yield* setHome(other.id)
      const work = yield* folders.create(ben.id, folder([grp(other.id)]))
      yield* folders.pin(ben.id, null, grp(other.id), true)
      const file = yield* media.upload(owner.id, "image/png", PNG, { name: "pic" } as never)
      yield* send(owner.id, c, "", {
        content: { _tag: "media", items: [{ _tag: "upload", mediaId: file.id as MediaId }] } as never,
      })
      yield* stories.post(owner.id, {
        content: { _tag: "text", text: "hi", background: 1 },
        caption: "",
        audience: null,
        groupId: other.id,
        hours: 24,
        keepOnProfile: false,
        allowSaving: true,
      } as never)
      const connection = yield* (yield* ConnectionService).save(owner.id, other.id, null, {
        kind: "webhook",
        name: "Hook",
        roomId: other.room.id,
        enabled: true,
      } as never)
      const { ticket } = yield* media.ticket(ben.id, (yield* session(ben.id)).id)

      /** What ben sees of the Group, each through its own path. */
      const sees = Effect.gen(function* () {
        const ok = <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.map(Effect.option(self), (o) => o._tag === "Some")
        return {
          home: (yield* conversations.home(ben.id)).some((r) => r.type === "group" && r.group.id === other.id),
          pushedRow: (yield* conversations.groupRow(ben.id, other.id)) !== null,
          folder: (yield* folders.get(ben.id)).folders[0]!.include.length > 0,
          inbox: (yield* (yield* InboxService).list(ben.id, null, 50)).some((i) => i.messageId === old.id),
          story: (yield* stories.feed(ben.id)).rings.length > 0,
          group: yield* ok((yield* GroupService).get(ben.id, other.id)),
          permission: yield* ok(permissions.forRoom(other.room.id, ben.id)),
          list: yield* ok(messages.list(ben.id, c, null, 10)),
          search: yield* ok(messages.search(ben.id, c, "secret", 10)),
          thread: yield* ok(messages.thread(ben.id, old.id, null, 10)),
          react: yield* ok(messages.react(ben.id, old.id, "👍", true)),
          forward: yield* ok(messages.forward(ben.id, [old.id], home.room.conversationId, false, crypto.randomUUID())),
          pins: yield* ok((yield* PinService).pinned(ben.id, c, null)),
          media: (yield* media.open(ticket, file.id)) !== null,
          connection: (yield* (yield* ConnectionService).row(connection.id)) !== null,
          events: (yield* conversations.participantPersons(c)).length > 0,
        }
      })
      const all = yield* sees
      // Forwarding goes to the Group that is hidden right now, so it is the one that can't work here.
      expect(all).toEqual({ ...Object.fromEntries(Object.keys(all).map((k) => [k, true])), forward: false })

      yield* setHome(home.id)
      const none = yield* sees
      expect(none).toEqual(Object.fromEntries(Object.keys(none).map((k) => [k, false])))
      expect(yield* tag(messages.list(ben.id, c, null, 10))).toBe("NotFound")
      expect(yield* tag(permissions.requireMember(other.id, ben.id))).toBe("NotFound")
      expect(yield* tag(send(owner.id, c, "hello?"))).toBe("NotFound")
      expect(yield* tag(folders.create(ben.id, folder([grp(other.id)])))).toBe("Invalid")
      // An edit made meanwhile doesn't lose the hidden Group.
      const edited = yield* folders.update(ben.id, work.id, folder([grp(home.id)]))
      expect(edited.include).toEqual([grp(home.id)])
      yield* folders.pin(ben.id, null, grp(home.id), true)
      expect((yield* folders.reorderPins(ben.id, null, [grp(home.id)])).pinned).toEqual([grp(home.id)])

      yield* setHome(other.id)
      expect(yield* sees).toEqual(all)
      expect((yield* folders.get(ben.id)).pinned).toEqual([grp(other.id)])
      expect((yield* sql`SELECT 1 FROM messages WHERE conversation_id = ${c}`).length).toBeGreaterThan(1)
      yield* setHome(home.id)
      expect((yield* folders.get(ben.id)).folders[0]!.include).toEqual([grp(home.id)])
    }),
  )

  it.effect("a channel's links leave out a Group the workspace hides", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const owner = yield* makePerson("owner")
      const hidden = yield* makeGroup("Hidden", owner.id, [])
      const home = yield* makeGroup("Home", owner.id, [])
      yield* sql`INSERT INTO conversations (id, kind, channel_id, created_at) VALUES ('c_ln', 'channel', 'ch_ln', 1)`
      yield* sql`INSERT INTO channels (id, conversation_id, name, visibility, created_at) VALUES ('ch_ln', 'c_ln', 'News', 'private', 1)`
      yield* sql`INSERT INTO channel_members (channel_id, member_id, role, show_in, joined_at) VALUES ('ch_ln', ${owner.id}, 'owner', 'both', 1)`
      for (const g of [hidden, home])
        yield* sql`INSERT INTO channel_links (channel_id, group_id, position, linked_by) VALUES ('ch_ln', ${g.id}, 1, ${owner.id})`
      const links = yield* (yield* ChannelService).links(owner.id, "ch_ln" as never)
      expect(links.map((l) => l.groupId)).toEqual([home.id])
    }),
  )

  it.effect("removing someone ends their sessions, sockets, computers and tokens; an invite brings them back", () =>
    Effect.gen(function* () {
      const url = yield* baseUrl
      const { owner, ben, cy, home } = yield* world
      const auth = yield* AuthService
      const groups = yield* GroupService
      const connectors = yield* ConnectorService
      const automations = yield* AutomationService
      const media = yield* MediaService
      const mine = yield* send(ben.id, home.room.conversationId, "I was here")

      const { connectorId, token, bot, fake } = yield* withBot(ben)
      yield* groups.addBot(ben.id, home.id, bot.id)
      const hook = yield* automations.save(ben.id, bot.id, null, automation({}))
      const [, id, secret] = /automations\/([^/]+)\/([^/]+)$/.exec(hook.webhookUrl!)!
      const s = yield* session(ben.id)
      const cySession = yield* session(cy.id)
      const { ticket } = yield* media.ticket(ben.id, s.id)
      const photo = yield* media.upload(ben.id, "image/png", PNG, { name: "pic" } as never)
      const wsTicket = yield* auth.issueTicket(s.token)
      const link = yield* connectors.createLink(ben.id)

      // The real socket takes over from the in-memory computer.
      yield* fake.drop
      const client = yield* connectConnector(url, token)
      yield* client["connector.hello"]({ machineName: "box", t3Version: "1", connectorVersion: "0.0.0" })
      yield* waitFor(botStatus(bot.id), (x) => x.state === "idle")
      const ended = yield* Effect.forkScoped(auth.sessionEnded(sha256(s.token)))
      yield* flush
      expect(yield* automations.knowsWebhook(id!, secret!)).toBe(true)
      expect(yield* media.open(ticket, photo.id)).not.toBeNull()

      yield* groups.removeMember(owner.id, home.id, asMember(ben.id))

      // Completes at once: the clock stands still, so the 30 s check can't be what ended it.
      yield* Fiber.join(ended)
      expect(yield* tag(auth.authenticate(s.token))).toBe("Unauthenticated")
      expect(yield* tag(auth.redeemTicket(wsTicket))).toBe("Unauthenticated")
      expect(yield* media.open(ticket, photo.id)).toBeNull()
      expect(yield* auth.authenticate(cySession.token)).toBe(cy.id)
      // The computer went offline and is refused, but not revoked (it would forget its token).
      yield* waitFor(botStatus(bot.id), (x) => x.state === "off")
      const dial = Effect.promise(() => fetch(`${url}/connector`, { headers: { authorization: `Bearer ${token}` } }))
      expect((yield* dial).status).toBe(401)
      expect(yield* connectors.isRevoked(connectorId)).toBe(false)
      expect(yield* liveConnector(token)).toBeNull()
      expect(yield* tag(connectors.claim(link.code, "new-box"))).toBe("Unauthenticated")
      expect(yield* automations.knowsWebhook(id!, secret!)).toBe(false)
      expect((yield* automations.webhook(id!, secret!, "x")).result).toBe("not-found")
      // A session that slipped in anyway opens nothing.
      const late = yield* session(ben.id)
      expect(yield* tag(auth.authenticate(late.token))).toBe("Unauthenticated")
      // Messages stay.
      const list = yield* (yield* MessageService).list(cy.id, home.room.conversationId, null, 50)
      expect(list.some((m) => m.id === mine.id && m.body === "I was here")).toBe(true)

      const invite = yield* groups.createInvite(owner.id, home.id, 3_600_000, null)
      yield* groups.join(ben.id, invite.code)
      expect(yield* auth.authenticate(late.token)).toBe(ben.id)
      expect(yield* liveConnector(token)).toBe(connectorId)
      expect((yield* dial).status).not.toBe(401)
      expect(yield* automations.knowsWebhook(id!, secret!)).toBe(true)
    }),
  )

  it.effect("a ban ends access the same way, and an invite doesn't undo it", () =>
    Effect.gen(function* () {
      const { owner, ben, cy, home } = yield* world
      const auth = yield* AuthService
      const groups = yield* GroupService
      const s = yield* session(ben.id)
      yield* makeAdmin(home.id, cy.id)
      yield* (yield* BanService).ban(cy.id, home.id, ben.id, null)
      expect(yield* tag(auth.authenticate(s.token))).toBe("Unauthenticated")
      const invite = yield* groups.createInvite(owner.id, home.id, 3_600_000, null)
      expect(yield* tag(groups.join(ben.id, invite.code))).toBe("Forbidden")
    }),
  )

  it.effect("a refused removal signs nobody out", () =>
    Effect.gen(function* () {
      const { owner, ben, cy, home } = yield* world
      const auth = yield* AuthService
      const groups = yield* GroupService
      const [o, b] = [yield* session(owner.id), yield* session(ben.id)]
      expect(yield* tag(groups.removeMember(cy.id, home.id, asMember(ben.id)))).toBe("Forbidden")
      yield* makeAdmin(home.id, cy.id)
      expect(yield* tag(groups.removeMember(cy.id, home.id, asMember(owner.id)))).toBe("Invalid")
      expect(yield* auth.authenticate(o.token)).toBe(owner.id)
      expect(yield* auth.authenticate(b.token)).toBe(ben.id)
    }),
  )

  it.effect("a removed person's Bot runs for nobody until they are back", () =>
    Effect.gen(function* () {
      const { owner, ben, cy, home } = yield* world
      const groups = yield* GroupService
      const access = yield* BotAccess
      const automations = yield* AutomationService
      const sql = yield* SqlClient.SqlClient
      const { bot, fake } = yield* withBot(ben)
      yield* groups.addBot(ben.id, home.id, bot.id)
      const daily = yield* automations.save(
        ben.id,
        bot.id,
        null,
        automation({ when: { _tag: "interval", minutes: 60 } as never }),
      )
      expect(yield* access.levelOf(bot.id, cy.id, "member", home.id)).toBe("user")
      yield* groups.removeMember(owner.id, home.id, asMember(ben.id))

      // The in-memory computer is still online here, so only the rule stops the Bot.
      expect(yield* access.levelOf(bot.id, cy.id, "member", home.id)).toBe("blocked")
      expect(yield* tag((yield* BotService).openChat(cy.id, bot.id))).toBe("Forbidden")
      yield* send(cy.id, home.room.conversationId, `@${bot.handle} hello`)
      yield* sql`UPDATE automations SET next_at = -1 WHERE id = ${daily.id}`
      yield* claimDue()
      expect(yield* sql`SELECT 1 FROM automation_runs WHERE automation_id = ${daily.id}`).toHaveLength(0)
      // A run queued before they left is skipped, which doesn't count as a failure.
      yield* automations.queueRun(daily.id, { reason: "Webhook" })
      yield* schedulerRound
      const runs = sql<{ outcome: string }>`SELECT outcome FROM automation_runs WHERE automation_id = ${daily.id}`
      yield* waitFor(runs, (r) => r[0]?.outcome === "skipped")
      expect((yield* automations.load(daily.id))!.failures).toBe(0)
      expect(yield* turnStates(bot.id)).toEqual([])
      expect(fake.starts()).toHaveLength(0)

      const invite = yield* groups.createInvite(owner.id, home.id, 3_600_000, null)
      yield* groups.join(ben.id, invite.code)
      yield* send(cy.id, home.room.conversationId, `@${bot.handle} hello again`)
      yield* waitFor(turnStates(bot.id), (t) => t.length === 1)
      yield* claimDue()
      expect(yield* runs).toHaveLength(2)
    }),
  )

  it.effect("a hidden Group is no home for a Bot, and none of a Bot's settings there show", () =>
    Effect.gen(function* () {
      const { ben, home, other } = yield* world
      const kinds = yield* BotKinds
      const places = yield* BotPlaces
      const automations = yield* AutomationService
      const { bot, connectorId, fake } = yield* withBot(ben)
      const groupBot = (homeGroupId: GroupId, handle: string) =>
        Effect.flatMap(BotService, (bots) =>
          bots.create(ben.id, {
            connectorId,
            t3ProjectId: "proj-1" as never,
            handle: `${handle}${bot.handle}`,
            displayName: "Desk",
            replyIn: "mention",
            runtimeMode: "auto",
            model: null,
            kind: "group",
            homeGroupId,
          }),
        )
      expect(yield* tag(groupBot(other.id, "a"))).toBe("NotFound")
      expect(yield* tag(kinds.set(ben.id, bot.id, "group", other.id))).toBe("NotFound")

      // In both Groups from before the workspace was turned on.
      yield* (yield* GroupService).addBot(ben.id, home.id, bot.id)
      const sql = yield* SqlClient.SqlClient
      yield* sql`INSERT INTO group_members (group_id, member_id, role, joined_at) VALUES (${other.id}, ${bot.id}, 'member', 1)`
      expect((yield* places.list(ben.id, bot.id)).map((p) => p.groupId)).toEqual([home.id])
      expect(yield* tag(places.set(ben.id, bot.id, other.id, { mode: "auto" }))).toBe("NotFound")
      expect(yield* tag(places.inGroup(ben.id, other.id))).toBe("NotFound")
      expect(yield* tag(automations.notes(ben.id, bot.id, other.id))).toBe("Invalid")
      expect((yield* kinds.changes(ben.id, bot.id, "me", null)).groups.map((g) => g.id)).toEqual([home.id])

      // Its home was hidden since: it runs nothing, and its owner may still pick another kind.
      const desk = yield* groupBot(home.id, "b")
      const mine = yield* automations.save(
        ben.id,
        desk.id,
        null,
        automation({ target: { _tag: "conversation", conversationId: home.room.conversationId } }),
      )
      const next = yield* makeGroup("Next", ben.id, [])
      yield* automations.queueRun(mine.id, { reason: "Webhook" })
      yield* schedulerRound
      yield* waitFor(
        sql<{ summary: string }>`SELECT summary FROM automation_runs WHERE automation_id = ${mine.id}`,
        (r) => r[0]?.summary === "Its Group is hidden in this workspace",
      )
      expect(fake.starts()).toHaveLength(0)
      yield* kinds.set(ben.id, desk.id, "group", next.id)
      expect((yield* places.inGroup(ben.id, next.id)).map((b) => b.botId)).toEqual([desk.id])
    }),
  )

  it.effect("a removed person's Group Bot leaves with them, and their templates are gone until they are back", () =>
    Effect.gen(function* () {
      const { owner, ben, cy, home } = yield* world
      const groups = yield* GroupService
      const templates = yield* TemplateService
      const sharing = yield* TemplateSharing
      const { bot } = yield* withBot(ben)
      yield* (yield* BotKinds).set(ben.id, bot.id, "group", home.id)
      yield* (yield* BotService).update(ben.id, bot.id, { soul: "Kind" })
      const draft = yield* sharing.draft(ben.id, bot.id, {}, false)
      const { id } = yield* sharing.publish(ben.id, bot.id, {}, draft.digest!, true)
      const ref = { _tag: "server", id } as const
      const listed = Effect.map(templates.list(cy.id, { tab: "server" }), (page) =>
        page.templates.filter((t) => t.ref._tag === "server" && t.ref.id === id),
      )
      expect(yield* listed).toHaveLength(1)
      // The workspace's owner needs no NAWAH_ADMINS to look after its gallery.
      expect((yield* templates.get(owner.id, ref)).status.canUnlist).toBe(true)
      expect((yield* templates.get(cy.id, ref)).status.canUnlist).toBe(false)
      expect(yield* tag(sharing.unlist(cy.id, id, true, false))).toBe("Forbidden")
      yield* sharing.unlist(owner.id, id, true, false)
      yield* sharing.unlist(owner.id, id, false, false)

      expect(yield* groups.removeMember(owner.id, home.id, asMember(ben.id))).toEqual([bot.id])
      expect(yield* (yield* BotService).load(bot.id)).toMatchObject({ kind: "me", homeGroupId: null })
      expect(yield* listed).toHaveLength(0)
      expect(yield* tag(templates.get(cy.id, ref))).toBe("NotFound")
      expect(yield* tag(templates.exact(cy.id, ref, draft.digest!))).toBe("NotFound")
      const invite = yield* groups.createInvite(owner.id, home.id, 3_600_000, null)
      yield* groups.join(ben.id, invite.code)
      expect(yield* listed).toHaveLength(1)
    }),
  )

  it.effect("what someone asked a coworker's Bot before being removed doesn't run after", () =>
    Effect.gen(function* () {
      const { owner, ben, cy, home } = yield* world
      const { bot, fake } = yield* withBot(cy)
      yield* (yield* GroupService).addBot(cy.id, home.id, bot.id)
      const room = home.room.conversationId
      yield* send(owner.id, room, `@${bot.handle} first`)
      yield* until(fake.starts, (all) => all.length === 1)
      // The Bot is busy, so these wait.
      yield* send(ben.id, room, `@${bot.handle} from ben`)
      yield* send(owner.id, room, `@${bot.handle} third`)
      yield* waitFor(turnStates(bot.id), (t) => t.length === 3)
      yield* (yield* GroupService).removeMember(owner.id, home.id, asMember(ben.id))
      yield* fake.emit(bot.id, (turnId) => ({ _tag: "Completed", turnId, text: "done" }) as never)
      yield* until(fake.starts, (all) => all.length === 2)
      expect(fake.starts()[1]!.text).toContain("third")
      expect((yield* turnStates(bot.id))[1]).toBe("stopped")
    }),
  )

  it.effect("search and new Chats reach only members; a Chat from before stays open", () =>
    Effect.gen(function* () {
      const { owner, ben, cy, outsider, home } = yield* world
      const people = yield* PeopleService
      const conversations = yield* ConversationService
      const found = (q: string) =>
        Effect.map(people.search(ben.id, q, 20), (r) => r.map((p) => p.person.id as PersonId))
      expect(yield* found(cy.handle)).toEqual([cy.id])
      expect(yield* found(outsider.handle)).toEqual([])
      expect(yield* tag(conversations.openChat(ben.id, outsider.id))).toBe("Forbidden")
      const chat = yield* conversations.openChat(ben.id, cy.id)
      yield* (yield* GroupService).removeMember(owner.id, home.id, asMember(cy.id))
      expect(yield* found(cy.handle)).toEqual([])
      expect((yield* conversations.openChat(ben.id, cy.id)).id).toBe(chat.id)
      expect(yield* tag(conversations.openChat(owner.id, cy.id))).toBe("Forbidden")
    }),
  )

  it.effect("coworkers count as contacts for privacy; blocks and exceptions still win", () =>
    Effect.gen(function* () {
      const { owner, ben, cy, outsider } = yield* world
      const sql = yield* SqlClient.SqlClient
      const privacy = yield* Privacy
      const rule = (deny: ReadonlyArray<string>) => sql`
        INSERT INTO privacy_rules (person_id, key, base, allow, deny)
        VALUES (${ben.id}, 'messages', 'contacts', '[]'::jsonb, ${JSON.stringify(deny)}::jsonb)
        ON CONFLICT (person_id, key) DO UPDATE SET deny = EXCLUDED.deny`
      yield* rule([])
      expect(yield* privacy.allowedViewers(ben.id, [owner.id, cy.id, outsider.id], "messages")).toEqual(
        new Set([owner.id, cy.id]),
      )
      expect(yield* privacy.isContact(ben.id, cy.id)).toBe(true)
      expect(yield* privacy.isContact(ben.id, outsider.id)).toBe(false)
      yield* rule([cy.id])
      expect(yield* privacy.canSee(cy.id, ben.id, "messages")).toBe(false)
      yield* rule([])
      yield* sql`INSERT INTO blocks (person_id, blocked_id, created_at) VALUES (${ben.id}, ${cy.id}, 1)`
      expect(yield* privacy.canSee(cy.id, ben.id, "messages")).toBe(false)
      expect(yield* tag((yield* ConversationService).openChat(cy.id, ben.id))).toBe("Forbidden")
    }),
  )
})

it.layer(
  makeTestApp(PhotoStore.layerMemory, {
    owner: { ...OPEN_SETTINGS, rules: { ...OPEN_SETTINGS.rules, createGroups: "owner" } },
  }),
  { timeout: 120_000 },
)("an open server where only its owner makes Groups", (it) => {
  it.effect("refuses everyone else, and people still leave as they like", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const groups = yield* GroupService
      const [owner, ben] = [yield* makePerson("owner"), yield* makePerson("ben")]
      yield* sql`UPDATE server_state SET owner_id = ${owner.id}`
      expect(yield* tag(groups.create(ben.id, "Mine", "general", []))).toBe("Forbidden")
      const { group } = yield* groups.create(owner.id, "Team", "general", [ben.id])
      const s = yield* session(ben.id)
      yield* groups.leave(ben.id, group.id)
      expect(yield* (yield* AuthService).authenticate(s.token)).toBe(ben.id)
    }),
  )
})
