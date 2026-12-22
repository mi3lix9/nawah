import {
  Forbidden,
  Invalid,
  isOutsideMember,
  MAX_CONNECTIONS_PER_GROUP,
  NotFound,
  type Connection,
  type ConnectionDraft,
  type ConnectionId,
  type ConnectionKind,
  type ConversationId,
  type GroupId,
  type MemberId,
  type Message,
  type MessageId,
  type OutsideContact,
  type PersonId,
  type RoomId,
} from "@nawah/contracts"
import { Context, Effect, Layer, Queue } from "effect"
import { SqlClient } from "effect/sql"
import { connectionsOff, OwnerSettingsRef } from "../config/ownerSettings.ts"
import { ServerConfig } from "../config/ServerConfig.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { MessageService } from "../messages/MessageService.ts"
import { GroupPermissions, inGroup, inRoom, requireFlag } from "../permissions/GroupPermissions.ts"
import { asPerson, newId, now, randomToken } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { OutsideHttp } from "./OutsideHttp.ts"
import { getMe } from "./telegramApi.ts"

/** A Connection as stored, secrets included: never leaves the server. */
export interface ConnectionRow {
  readonly id: string
  readonly groupId: string
  readonly roomId: string
  readonly kind: ConnectionKind
  readonly name: string
  readonly enabled: boolean
  readonly hookKey: string
  readonly secret: string | null
  readonly fromAddress: string | null
  readonly handle: string | null
  readonly lastError: string | null
  readonly pollOffset: number
  readonly createdAt: number
}

export const CONNECTION_COLUMNS =
  "id, group_id, room_id, kind, name, enabled, hook_key, secret, from_address, handle, last_error, poll_offset::float8 AS poll_offset, created_at"

/** Where outside messages come in, for the Group's admins (`Connection.address`). */
export const addressOf = (row: ConnectionRow, publicUrl: string): string => {
  const base = publicUrl.replace(/\/$/, "")
  switch (row.kind) {
    case "webhook":
      return `${base}/api/hooks/connections/${row.id}/${row.hookKey}`
    case "email":
      return `${base}/api/hooks/connections/${row.id}/${row.hookKey}/email`
    case "telegram":
      return row.handle ?? ""
    case "web-chat":
      return `${base}/api/chat/${row.id}/widget.js`
  }
}

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/

export class ConnectionService extends Context.Service<
  ConnectionService,
  {
    /** The Group's Connections; `address` only for those with ManageGroup. */
    list(me: PersonId, groupId: GroupId): Effect.Effect<Array<Connection>, NotFound | Forbidden>
    /** Creates (`id` null) or changes one. ManageGroup. A Telegram token is checked with Telegram first. */
    save(
      me: PersonId,
      groupId: GroupId,
      id: ConnectionId | null,
      draft: ConnectionDraft,
    ): Effect.Effect<Connection, NotFound | Forbidden | Invalid>
    delete(me: PersonId, id: ConnectionId): Effect.Effect<void, NotFound | Forbidden>
    /** A new `hook_key`: the inbound URL changes and the old one answers 404. ManageGroup; webhook and email only. */
    rotateKey(me: PersonId, id: ConnectionId): Effect.Effect<Connection, NotFound | Forbidden | Invalid>
    /** Outside people who wrote in through the room's Connections. Members who see the room. */
    contacts(me: PersonId, roomId: RoomId): Effect.Effect<Array<OutsideContact>, NotFound | Forbidden>
    /** Who handles a Thread: null, or a person or Bot of the conversation. Members who may reply in threads there. */
    setOwner(
      me: PersonId,
      conversationId: ConversationId,
      rootMessageId: MessageId,
      owner: MemberId | null,
    ): Effect.Effect<Message, NotFound | Forbidden | Invalid>
    /** The stored row, secrets included (adapters); null when gone, in a Group the workspace hides, or Connections are off. */
    row(id: string): Effect.Effect<ConnectionRow | null>
    /** Records (or clears) the last delivery or poll failure and tells the Group when it changed. */
    setError(id: string, error: string | null): Effect.Effect<void>
    /** Waits until a Connection is saved or deleted on this server (the Telegram poller's wake-up). */
    awaitChange: Effect.Effect<void>
  }
>()("@nawah/server/connections/ConnectionService") {
  static readonly layer = Layer.effect(
    ConnectionService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const permissions = yield* GroupPermissions
      const conversations = yield* ConversationService
      const messages = yield* MessageService
      const events = yield* LiveEvents
      const { publicUrl } = yield* ServerConfig
      const http = yield* OutsideHttp
      const changes = yield* Queue.sliding<void>(1)
      const { rules } = yield* OwnerSettingsRef
      const connectionsOn = Effect.suspend(() => (rules.connections ? Effect.void : Effect.fail(connectionsOff)))

      const stored = (id: string) =>
        sql<ConnectionRow>`SELECT ${sql.unsafe(CONNECTION_COLUMNS)} FROM connections
          WHERE id = ${id} AND ${workspace.groupShown(sql`group_id`)}`.pipe(
          Effect.map((rows) => rows[0] ?? null),
          Effect.orDie,
        )

      /** With Connections off there is none, so hooks, web chat, the poller and the outbox all find nothing to do. */
      const row = (id: string) => (rules.connections ? stored(id) : Effect.succeed(null))

      const toConnection = (r: ConnectionRow, admin: boolean): Connection => ({
        id: r.id as ConnectionId,
        groupId: r.groupId as GroupId,
        roomId: r.roomId as RoomId,
        kind: r.kind,
        name: r.name,
        enabled: r.enabled,
        address: admin ? addressOf(r, publicUrl) : null,
        fromAddress: r.fromAddress,
        lastError: r.lastError,
        createdAt: r.createdAt,
      })

      const isAdmin = (groupId: string, memberId: string) =>
        permissions.forGroup(groupId as GroupId, memberId).pipe(
          Effect.map((set) => set.includes("ManageGroup")),
          Effect.orElseSucceed(() => false),
        )

      /** Every person in the Group hears about it; admins get the address. */
      const announce = Effect.fnUntraced(function* (r: ConnectionRow, removed: boolean) {
        const people = yield* sql<{ memberId: string }>`
          SELECT member_id FROM group_members WHERE group_id = ${r.groupId} AND member_id LIKE 'p\\_%'`.pipe(
          Effect.orDie,
        )
        const admins: Array<PersonId> = []
        const others: Array<PersonId> = []
        for (const p of people) ((yield* isAdmin(r.groupId, p.memberId)) ? admins : others).push(asPerson(p.memberId))
        yield* Queue.offer(changes, undefined)
        if (removed) {
          yield* events.publish([...admins, ...others], {
            _tag: "ConnectionRemoved",
            id: r.id as ConnectionId,
            groupId: r.groupId as GroupId,
          })
          return
        }
        yield* events.publish(admins, { _tag: "ConnectionUpserted", connection: toConnection(r, true) })
        yield* events.publish(others, { _tag: "ConnectionUpserted", connection: toConnection(r, false) })
      })

      const list = Effect.fn("ConnectionService.list")(function* (me: PersonId, groupId: GroupId) {
        yield* permissions.requireMember(groupId, me)
        if (!rules.connections) return []
        const admin = yield* isAdmin(groupId, me)
        const rows = yield* sql<ConnectionRow>`
          SELECT ${sql.unsafe(CONNECTION_COLUMNS)} FROM connections WHERE group_id = ${groupId} ORDER BY created_at, id`.pipe(
          Effect.orDie,
        )
        return rows.map((r) => toConnection(r, admin))
      })

      const save = Effect.fn("ConnectionService.save")(function* (
        me: PersonId,
        groupId: GroupId,
        id: ConnectionId | null,
        draft: ConnectionDraft,
      ) {
        yield* connectionsOn
        yield* permissions.require(inGroup(groupId), me, "ManageGroup")
        const [room] = yield* sql<{ groupId: string }>`SELECT group_id FROM rooms WHERE id = ${draft.roomId}`.pipe(
          Effect.orDie,
        )
        if (!room || room.groupId !== groupId) return yield* new NotFound({ what: "room", id: draft.roomId })
        const old = id === null ? null : yield* row(id)
        if (id !== null && (!old || old.groupId !== groupId)) return yield* new NotFound({ what: "connection", id })
        if (old && old.kind !== draft.kind) return yield* new Invalid({ message: "A Connection's kind can't change" })

        const fromAddress = draft.fromAddress?.trim() || null
        if (draft.kind === "email") {
          const from = fromAddress ?? old?.fromAddress ?? null
          if (from === null || !EMAIL.test(from))
            return yield* new Invalid({ message: "Set the address replies go out from" })
        }
        let secret = old?.secret ?? null
        let handle = old?.handle ?? null
        const newSecret = draft.secret?.trim() || null
        if (draft.kind === "telegram") {
          if (newSecret !== null && newSecret !== secret) {
            handle = yield* getMe(newSecret).pipe(
              Effect.provideService(OutsideHttp, http),
              Effect.mapError((e) => new Invalid({ message: `Telegram: ${e.reason}` })),
            )
            secret = newSecret
          }
          if (secret === null) return yield* new Invalid({ message: "Paste the bot token from @BotFather" })
        } else if (newSecret !== null) {
          return yield* new Invalid({ message: "Only a Telegram Connection takes a token" })
        }

        const t = yield* now
        const saved = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              if (old === null) {
                // The count is read under the Group's row lock, so two saves can't both take the last place.
                yield* sql`SELECT 1 FROM groups WHERE id = ${groupId} FOR UPDATE`
                const [{ n }] = (yield* sql<{ n: number }>`
                  SELECT count(*)::int AS n FROM connections WHERE group_id = ${groupId}`) as [{ n: number }]
                if (n >= MAX_CONNECTIONS_PER_GROUP) return null
                const [created] = yield* sql<ConnectionRow>`
                  INSERT INTO connections (id, group_id, room_id, kind, name, enabled, hook_key, secret, from_address, handle,
                                           created_by, created_at)
                  VALUES (${newId("cn")}, ${groupId}, ${draft.roomId}, ${draft.kind}, ${draft.name}, ${draft.enabled},
                          ${randomToken()}, ${secret}, ${fromAddress}, ${handle}, ${me}, ${t})
                  RETURNING ${sql.unsafe(CONNECTION_COLUMNS)}`
                return created!
              }
              const [updated] = yield* sql<ConnectionRow>`
                UPDATE connections SET room_id = ${draft.roomId}, name = ${draft.name}, enabled = ${draft.enabled},
                  secret = ${secret}, from_address = COALESCE(${fromAddress}, from_address), handle = ${handle},
                  -- A new token starts the poll over and forgets the old failure.
                  poll_offset = CASE WHEN secret IS DISTINCT FROM ${secret} THEN 0 ELSE poll_offset END,
                  last_error = CASE WHEN secret IS DISTINCT FROM ${secret} OR NOT enabled THEN NULL ELSE last_error END
                WHERE id = ${old.id} RETURNING ${sql.unsafe(CONNECTION_COLUMNS)}`
              return updated!
            }),
          )
          .pipe(Effect.orDie)
        if (saved === null)
          return yield* new Invalid({ message: `A Group has at most ${MAX_CONNECTIONS_PER_GROUP} Connections` })
        yield* announce(saved, false)
        return toConnection(saved, true)
      })

      const del = Effect.fn("ConnectionService.delete")(function* (me: PersonId, id: ConnectionId) {
        const r = yield* stored(id)
        if (!r) return yield* new NotFound({ what: "connection", id })
        yield* permissions.require(inGroup(r.groupId as GroupId), me, "ManageGroup")
        yield* sql`DELETE FROM connections WHERE id = ${id}`.pipe(Effect.orDie)
        yield* announce(r, true)
      })

      const rotateKey = Effect.fn("ConnectionService.rotateKey")(function* (me: PersonId, id: ConnectionId) {
        yield* connectionsOn
        const r = yield* row(id)
        if (!r) return yield* new NotFound({ what: "connection", id })
        yield* permissions.require(inGroup(r.groupId as GroupId), me, "ManageGroup")
        if (r.kind !== "webhook" && r.kind !== "email")
          return yield* new Invalid({ message: "Only a webhook or email Connection has a key in its address" })
        const [next] = yield* sql<ConnectionRow>`
          UPDATE connections SET hook_key = ${randomToken()} WHERE id = ${id}
          RETURNING ${sql.unsafe(CONNECTION_COLUMNS)}`.pipe(Effect.orDie)
        yield* announce(next!, false)
        return toConnection(next!, true)
      })

      const contacts = Effect.fn("ConnectionService.contacts")(function* (me: PersonId, roomId: RoomId) {
        yield* permissions.require(inRoom(roomId), me, "ViewRoom")
        const rows = yield* sql<{
          id: string
          connectionId: string
          kind: ConnectionKind
          name: string
          address: string
          createdAt: number
        }>`
          SELECT oc.id, oc.connection_id, c.kind, oc.name, oc.address, oc.created_at
          FROM outside_contacts oc JOIN connections c ON c.id = oc.connection_id
          WHERE c.room_id = ${roomId} ORDER BY oc.created_at DESC, oc.id LIMIT 1000`.pipe(Effect.orDie)
        return rows.map((r): OutsideContact => ({
          id: r.id as MemberId,
          connectionId: r.connectionId as ConnectionId,
          kind: r.kind,
          name: r.name,
          address: r.address,
          createdAt: r.createdAt,
        }))
      })

      const setOwner = Effect.fn("ConnectionService.setOwner")(function* (
        me: PersonId,
        conversationId: ConversationId,
        rootMessageId: MessageId,
        owner: MemberId | null,
      ) {
        const { conversation } = yield* conversations.require(conversationId, me)
        const flags =
          conversation.roomId === null ? null : yield* permissions.forRoom(conversation.roomId as RoomId, me)
        if (flags !== null) yield* requireFlag(flags, "SendInThreads")
        const [root] = yield* sql<{
          threadRootId: string | null
          deletedAt: number | null
          authorId: string
          threadOwner: string | null
        }>`
          SELECT thread_root_id, deleted_at, author_id, thread_owner FROM messages
          WHERE id = ${rootMessageId} AND conversation_id = ${conversationId}`.pipe(Effect.orDie)
        if (!root || root.deletedAt !== null) return yield* new NotFound({ what: "message", id: rootMessageId })
        if (root.threadRootId !== null)
          return yield* new Invalid({ message: "Only a Thread's first message has an owner" })
        // Any member takes over an outside person's Thread; anywhere else only a room admin sets the owner, and
        // whoever owns a Thread may let it go.
        const admin = flags !== null && (flags.includes("ManageMessages") || flags.includes("ManageGroup"))
        const releasing = owner === null && root.threadOwner === me
        if (!isOutsideMember(root.authorId) && !admin && !releasing)
          return yield* new Forbidden({ message: "Only an admin can set who handles this Thread" })
        if (owner !== null) {
          if (isOutsideMember(owner)) return yield* new Invalid({ message: "An outside person can't own a Thread" })
          const [member] = yield* sql`
            SELECT 1 FROM participants WHERE conversation_id = ${conversationId} AND member_id = ${owner}`.pipe(
            Effect.orDie,
          )
          if (!member) return yield* new Invalid({ message: "The owner must be a member here" })
        }
        yield* sql`UPDATE messages SET thread_owner = ${owner} WHERE id = ${rootMessageId}`.pipe(Effect.orDie)
        return yield* messages.republish(rootMessageId)
      })

      const setError = Effect.fn("ConnectionService.setError")(function* (id: string, error: string | null) {
        const [changed] = yield* sql<ConnectionRow>`
          UPDATE connections SET last_error = ${error} WHERE id = ${id} AND last_error IS DISTINCT FROM ${error}
          RETURNING ${sql.unsafe(CONNECTION_COLUMNS)}`.pipe(Effect.orDie)
        if (changed) yield* announce(changed, false)
      })

      return ConnectionService.of({
        list,
        save,
        delete: del,
        rotateKey,
        contacts,
        setOwner,
        row,
        setError,
        awaitChange: Queue.take(changes),
      })
    }),
  )
}
