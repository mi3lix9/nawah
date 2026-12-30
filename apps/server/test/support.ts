import { PgClient } from "@effect/sql-pg"
import type {
  ConversationId,
  GroupId,
  LinkChoice,
  LiveEvent,
  Message,
  MessageId,
  NewContent,
  NewPost,
  Person,
  PersonId,
  StickerSpan,
} from "@nawah/contracts"
import { Duration, Effect, Layer, Redacted, Stream } from "effect"
import { SqlClient } from "effect/sql"
import { inject } from "vitest"
import { makeAppLayer } from "../src/AppLayer.ts"
import type { BotGates } from "../src/connections/BotGates.ts"
import type { Inbound } from "../src/connections/InboundSettings.ts"
import { OutsideHttp } from "../src/connections/OutsideHttp.ts"
import { AuthService } from "../src/auth/AuthService.ts"
import type { OwnerSettings } from "../src/config/ownerSettings.ts"
import { Conversation } from "../src/conversations/Conversation.ts"
import { dbLayer } from "../src/db/Db.ts"
import { ConversationService } from "../src/conversations/ConversationService.ts"
import { LiveEvents } from "../src/events/LiveEvents.ts"
import { GroupService } from "../src/groups/GroupService.ts"
import { ClusterSql } from "../src/db/Db.ts"
import { PhotoStore } from "../src/groups/PhotoStore.ts"
import { GroupPermissions } from "../src/permissions/GroupPermissions.ts"
import type { PushHttp } from "../src/push/PushHttp.ts"
import type { PushKeys } from "../src/push/settings.ts"
import { Remote, RemoteError } from "../src/media/Remote.ts"

/** A fresh database in the shared container, so test files never see each other's rows or cluster state. */
export const freshDatabaseUrl = Effect.gen(function* () {
  const uri = new URL(inject("pgUri"))
  const name = `t_${Math.random().toString(36).slice(2, 10)}`
  const admin = yield* SqlClient.SqlClient
  yield* admin.unsafe(`CREATE DATABASE ${name}`)
  uri.pathname = `/${name}`
  return uri.toString()
}).pipe(Effect.provide(PgClient.layer({ url: Redacted.make(inject("pgUri")), maxConnections: 1 })))

const testDb = (url: string) => dbLayer(url, { idleTimeout: Duration.infinity, connectTimeout: Duration.infinity })

/**
 * Most tests are about what Bots do once people agreed: here nobody has to be asked, and a "no" still counts. The real
 * `bot_may_read` runs in the tests with `consent: "asked"` (BotConsent.test.ts), on every path.
 */
const agreed = Layer.effectDiscard(
  Effect.gen(function* () {
    const sql = yield* ClusterSql
    const [there] = yield* sql`SELECT 1 FROM pg_proc WHERE proname = 'bot_may_read_asked'`
    if (there) return
    yield* sql`ALTER FUNCTION bot_may_read(text, text, text) RENAME TO bot_may_read_asked`
    yield* sql`
      CREATE FUNCTION bot_may_read(bot text, author text, conversation text) RETURNS boolean LANGUAGE sql STABLE AS $$
        SELECT bot_may_read_asked(bot, author, conversation) OR NOT EXISTS (
          SELECT 1 FROM ai_consents a WHERE a.person_id = author AND NOT a.allowed)
      $$`
  }),
)

/** The whole app (services, entities, single-runner cluster) on one database: a second one on it is a restart. */
export const testAppOn = (
  url: string,
  photos: Layer.Layer<PhotoStore>,
  extra: {
    readonly remote?: Layer.Layer<Remote>
    readonly outsideHttp?: Layer.Layer<OutsideHttp>
    readonly botGates?: Layer.Layer<BotGates>
    readonly resendApiKey?: string | null
    readonly inbound?: Partial<Inbound>
    readonly templates?: NonNullable<Parameters<typeof makeAppLayer>[1]>["templates"]
    readonly owner?: OwnerSettings
    readonly push?: PushKeys
    readonly pushHttp?: Layer.Layer<PushHttp>
    /** "asked": people have to allow a Bot first, as on a real server. Left out, whoever wasn't asked counts as agreed. */
    readonly consent?: "asked"
  } = {},
) =>
  // By the TestClock, a jump of an hour would close and open every idle connection 60 times: enough of them to run the
  // machine out of ports, and one being opened would time out at once.
  makeAppLayer(extra.consent === "asked" ? testDb(url) : agreed.pipe(Layer.provideMerge(testDb(url))), {
    photos,
    // Nothing reaches the real internet unless a test says so.
    remote:
      extra.remote ??
      Layer.succeed(
        Remote,
        Remote.of({
          resolve: () => Effect.fail(new RemoteError({ reason: "offline" })),
          get: () => Effect.fail(new RemoteError({ reason: "offline" })),
        }),
      ),
    // Connections never reach Resend or Telegram unless a test stands in for them.
    outsideHttp: extra.outsideHttp ?? OutsideHttp.layerOffline,
    ...(extra.botGates ? { botGates: extra.botGates } : {}),
    resendApiKey: extra.resendApiKey ?? null,
    ...(extra.inbound ? { inbound: extra.inbound } : {}),
    ...(extra.templates ? { templates: extra.templates } : {}),
    ...(extra.owner ? { owner: extra.owner } : {}),
    ...(extra.push ? { push: extra.push } : {}),
    ...(extra.pushHttp ? { pushHttp: extra.pushHttp } : {}),
    // No clock jump may reach a shard lock refresh: its SQL takes real time but its deadline is on the TestClock, so a
    // jump past both drops every shard, and the frozen clock never gets to the retry (every entity call hangs).
    shardingConfig: { shardLockRefreshInterval: "365 days", shardLockExpiration: "3650 days" },
  })

/** `testAppOn` a fresh database. */
export const makeTestApp = (...args: TestAppArgs) =>
  Layer.unwrap(Effect.map(freshDatabaseUrl, (url) => testAppOn(url, ...args)))

type TestAppArgs = Parameters<typeof testAppOn> extends [string, ...infer Rest] ? Rest : never

/** The test app with an in-memory photo bucket. */
export const TestApp = makeTestApp(PhotoStore.layerMemory)

let counter = 0
/** Signs up a person; handles are unique per call. */
export const signedUp = (name: string) =>
  Effect.gen(function* () {
    const auth = yield* AuthService
    const handle = `${name.toLowerCase()}_${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`
    return yield* auth.signUp({
      email: `${handle}@test.dev`,
      password: "correct horse",
      handle,
      displayName: name,
    })
  })

export const person = (name: string) => Effect.map(signedUp(name), (session) => session.person as Person)

/** Sends through the Conversation entity, like the RPC handler does. */
export const send = (
  author: PersonId,
  conversationId: ConversationId,
  body: string,
  opts: {
    clientId?: string
    threadRootId?: MessageId | null
    alsoSentToRoom?: boolean
    replyToId?: MessageId | null
    content?: NewContent | null
    post?: NewPost | null
    topicId?: string | null
    linkPreview?: LinkChoice
    stickers?: ReadonlyArray<StickerSpan>
  } = {},
) =>
  Effect.gen(function* () {
    const client = yield* Conversation.client
    return (yield* client(conversationId).Send({
      conversationId,
      authorId: author,
      body,
      clientId: opts.clientId ?? null,
      threadRootId: opts.threadRootId ?? null,
      alsoSentToRoom: opts.alsoSentToRoom ?? false,
      replyToId: opts.replyToId ?? null,
      content: opts.content ?? null,
      post: opts.post ?? null,
      topicId: opts.topicId ?? null,
      ...(opts.linkPreview !== undefined ? { linkPreview: opts.linkPreview } : {}),
      ...(opts.stickers !== undefined ? { stickers: opts.stickers } : {}),
    })) as Message
  })

/** A Group with `names` people in it (the first is the owner) and the given room names. */
export const groupWith = (names: ReadonlyArray<string>, rooms: ReadonlyArray<string> = ["general"]) =>
  Effect.gen(function* () {
    const groups = yield* GroupService
    const people = yield* Effect.forEach(names, person)
    const owner = people[0]!
    const { group, room } = yield* groups.create(owner.id, "Team", rooms[0]!, [])
    const extra = yield* Effect.forEach(rooms.slice(1), (r) =>
      groups.createRoom(owner.id, group.id, r, null, null, null),
    )
    // Set-up joins leave no notices, so tests count their own messages from seq 1.
    const sql = yield* SqlClient.SqlClient
    yield* sql`UPDATE groups SET join_off = true WHERE id = ${group.id}`
    for (const other of people.slice(1)) {
      const invite = yield* groups.createInvite(owner.id, group.id, 3_600_000, null)
      yield* groups.join(other.id, invite.code)
    }
    yield* sql`UPDATE groups SET join_off = false WHERE id = ${group.id}`
    return { people, owner, group, rooms: [room, ...extra] }
  })

/**
 * Makes a member an admin of the Group: gives them its Admin role (what part A's `roles.assign` does) and keeps
 * `group_members.role` in step. Writing the label alone grants nothing, since the roles decide.
 */
export const makeAdmin = (groupId: GroupId, memberId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    yield* sql`INSERT INTO group_member_roles (group_id, member_id, role_id)
               SELECT ${groupId}, ${memberId}, id FROM group_roles WHERE group_id = ${groupId} AND position = 1`
    yield* (yield* GroupPermissions).syncMemberRole(groupId, memberId)
  })

export { ConversationService }

/** Lets forked fibers (event listeners) run. Tests run on a frozen TestClock, so sleeping is not an option. */
export const flush = Effect.forEach(Array.from({ length: 20 }), () => Effect.yieldNow, { discard: true })

/** Collects everything the person's live stream delivers from now on. */
export const listen = (personId: PersonId) =>
  Effect.gen(function* () {
    const events = yield* LiveEvents
    const seen: Array<LiveEvent> = []
    yield* events.subscribe(personId).pipe(
      Stream.runForEach((e) => Effect.sync(() => void seen.push(e))),
      Effect.forkScoped,
    )
    yield* flush
    return seen
  })

/**
 * Polls in real time until `check` holds (up to 5 s). Needed after `TestClock.adjust`: the fibers it wakes
 * (the Presence sweeper) do real database work that finishes a moment later.
 */
export const eventually = <A, E, R>(read: Effect.Effect<A, E, R>, ok: (a: A) => boolean) =>
  Effect.gen(function* () {
    let last = yield* read
    for (let i = 0; i < 250 && !ok(last); i++) {
      yield* Effect.promise(() => Bun.sleep(20))
      last = yield* read
    }
    return last
  })
