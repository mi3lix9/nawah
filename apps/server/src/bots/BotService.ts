import {
  Conflict,
  isReservedHandle,
  Forbidden,
  Invalid,
  NotFound,
  type Bot,
  type BotId,
  type BotStatus,
  type BotWithStatus,
  type ChatMode,
  type ConnectorId,
  type Conversation,
  type ConversationId,
  type GroupId,
  type GuestAccess,
  type ModelSelection,
  type PersonId,
  type ReplyIn,
  type RuntimeMode,
  type T3ProjectId,
} from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { ConnectorService } from "../connectors/ConnectorService.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { LiveEvents } from "../events/LiveEvents.ts"
import { asMember, asPerson, dedupe, newId, now } from "../util.ts"
import { loadBots } from "./rows.ts"

export interface BotRow {
  readonly id: BotId
  readonly ownerId: PersonId
  readonly handle: string
  readonly displayName: string
  readonly connectorId: ConnectorId
  readonly t3ProjectId: T3ProjectId
  readonly t3ProjectName: string
  readonly replyIn: ReplyIn
  readonly chatMode: ChatMode
  readonly guestAccess: GuestAccess
  readonly runtimeMode: RuntimeMode
  readonly model: ModelSelection | null
}

export interface NewBot {
  readonly connectorId: ConnectorId
  readonly t3ProjectId: T3ProjectId
  readonly handle: string
  readonly displayName: string
  readonly replyIn: ReplyIn
  /** Left out: "threads" on create, unchanged on update. */
  readonly chatMode?: ChatMode | undefined
  /** Left out: "off" on create, unchanged on update. */
  readonly guestAccess?: GuestAccess | undefined
  readonly runtimeMode: RuntimeMode
  readonly model: ModelSelection | null
}

export class BotService extends Context.Service<
  BotService,
  {
    load(botId: BotId): Effect.Effect<BotRow | null>
    list(me: PersonId): Effect.Effect<Array<BotWithStatus>>
    /** Owner of the connector only. The handle must be free among people and Bots. */
    create(me: PersonId, input: NewBot): Effect.Effect<Bot, NotFound | Forbidden | Conflict | Invalid>
    update(
      me: PersonId,
      botId: BotId,
      change: Pick<NewBot, "displayName" | "replyIn" | "chatMode" | "guestAccess" | "runtimeMode" | "model">,
    ): Effect.Effect<Bot, NotFound | Forbidden>
    remove(me: PersonId, botId: BotId): Effect.Effect<void, NotFound | Forbidden>
    /** Owner only in v0. */
    openChat(me: PersonId, botId: BotId): Effect.Effect<Conversation, NotFound | Forbidden>
    /** Stores the Bot's status and tells everyone who shares a conversation with it. */
    setStatus(botId: BotId, status: Pick<BotStatus, "state" | "detail">): Effect.Effect<void>
    /** The people who see this Bot: its owner and everyone in a conversation it is in. */
    audience(botId: BotId): Effect.Effect<Array<PersonId>>
    /** NotFound if there is no such Bot, Forbidden if `me` doesn't own it. */
    requireOwner(me: PersonId, botId: BotId): Effect.Effect<BotRow, NotFound | Forbidden>
  }
>()("@nawah/server/bots/BotService") {
  static readonly layer = Layer.effect(
    BotService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const connectors = yield* ConnectorService
      const conversations = yield* ConversationService
      const events = yield* LiveEvents

      const load = Effect.fn("BotService.load")(function* (botId: BotId) {
        const [row] = yield* sql<BotRow>`
          SELECT id, owner_id, handle, display_name, connector_id, t3_project_id, t3_project_name, reply_in,
                 chat_mode, guest_access, runtime_mode, model
          FROM bots JOIN accounts USING (id) WHERE id = ${botId}`
        return row ?? null
      }, Effect.orDie)

      const requireOwner = Effect.fn("BotService.requireOwner")(function* (me: PersonId, botId: BotId) {
        const bot = yield* load(botId)
        if (!bot) return yield* new NotFound({ what: "bot", id: botId })
        if (bot.ownerId !== me) return yield* new Forbidden({ message: "This Bot isn't yours" })
        return bot
      })

      const one = (botId: BotId) =>
        loadBots(sql, [botId]).pipe(
          Effect.map(([b]) => b!.bot),
          Effect.orDie,
        )

      const list = Effect.fn("BotService.list")(function* (me: PersonId) {
        const ids = yield* sql<{
          id: string
        }>`SELECT id FROM bots JOIN accounts USING (id) WHERE owner_id = ${me} ORDER BY handle LIMIT 100`
        return yield* loadBots(
          sql,
          ids.map((r) => r.id),
        )
      }, Effect.orDie)

      const create = Effect.fn("BotService.create")(function* (me: PersonId, input: NewBot) {
        // Owner check, and the project's name from T3 itself, live: the client can't invent one.
        const projects = yield* connectors.projects(me, input.connectorId)
        const project = projects.find((p) => p.id === input.t3ProjectId)
        if (!project) return yield* new NotFound({ what: "project", id: input.t3ProjectId })
        if (isReservedHandle(input.handle)) return yield* new Conflict({ message: "That handle is taken" })
        const id = newId("b") as BotId
        const t = yield* now
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql`
              INSERT INTO accounts (id, kind, handle, display_name) VALUES (${id}, 'bot', ${input.handle}, ${input.displayName})`
              yield* sql`
              INSERT INTO bots (id, owner_id, connector_id, t3_project_id, t3_project_name, reply_in, chat_mode, guest_access,
                                runtime_mode, model, created_at)
              VALUES (${id}, ${me}, ${input.connectorId}, ${input.t3ProjectId}, ${project.name}, ${input.replyIn},
                      ${input.chatMode ?? "threads"}, ${input.guestAccess ?? "off"}, ${input.runtimeMode}, ${input.model === null ? null : JSON.stringify(input.model)}::jsonb, ${t})`
              yield* sql`INSERT INTO bot_status (bot_id, state, detail) VALUES (${id}, 'off', 'off, messages wait')`
            }),
          )
          .pipe(
            // A taken handle, even one a racing create or sign-up just took: the accounts unique index decides.
            Effect.catchTag("SqlError", () => Effect.fail(new Conflict({ message: "That handle is taken" }))),
          )
        return yield* one(id)
      })

      const update = Effect.fn("BotService.update")(function* (
        me: PersonId,
        botId: BotId,
        change: Pick<NewBot, "displayName" | "replyIn" | "chatMode" | "guestAccess" | "runtimeMode" | "model">,
      ) {
        yield* requireOwner(me, botId)
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql`UPDATE accounts SET display_name = ${change.displayName} WHERE id = ${botId}`
              yield* sql`
                UPDATE bots SET reply_in = ${change.replyIn}, runtime_mode = ${change.runtimeMode},
                                chat_mode = COALESCE(${change.chatMode ?? null}, chat_mode),
                                guest_access = COALESCE(${change.guestAccess ?? null}, guest_access),
                                model = ${change.model === null ? null : JSON.stringify(change.model)}::jsonb
                WHERE id = ${botId}`
            }),
          )
          .pipe(Effect.orDie)
        return yield* one(botId)
      })

      const audience = Effect.fn("BotService.audience")(function* (botId: BotId) {
        const rows = yield* sql<{ memberId: string }>`
          SELECT DISTINCT other.member_id FROM participants mine
          JOIN participants other ON other.conversation_id = mine.conversation_id AND other.member_id LIKE 'p\\_%'
          WHERE mine.member_id = ${botId}
          UNION SELECT owner_id FROM bots WHERE id = ${botId}`
        return rows.map((r) => asPerson(r.memberId))
      }, Effect.orDie)

      const setStatus = Effect.fn("BotService.setStatus")(function* (
        botId: BotId,
        status: Pick<BotStatus, "state" | "detail">,
      ) {
        yield* sql`
          INSERT INTO bot_status (bot_id, state, detail) VALUES (${botId}, ${status.state}, ${status.detail})
          ON CONFLICT (bot_id) DO UPDATE SET state = EXCLUDED.state, detail = EXCLUDED.detail`.pipe(Effect.orDie)
        yield* events.publish(yield* audience(botId), { _tag: "BotStatusChanged", status: { botId, ...status } })
      })

      const openChat = Effect.fn("BotService.openChat")(function* (me: PersonId, botId: BotId) {
        yield* requireOwner(me, botId)
        return yield* conversations.openBotChat(me, botId)
      })

      const remove = Effect.fn("BotService.remove")(function* (me: PersonId, botId: BotId) {
        yield* requireOwner(me, botId)
        const people = yield* audience(botId)
        const chats = yield* sql<{ id: string }>`SELECT id FROM conversations WHERE bot_id = ${botId}`.pipe(
          Effect.orDie,
        )
        const groups = yield* sql<{
          groupId: string
        }>`SELECT group_id FROM group_members WHERE member_id = ${botId}`.pipe(Effect.orDie)
        yield* sql
          .withTransaction(
            Effect.gen(function* () {
              // The bot-chat goes with its messages. Deleting the account cascades to the Bot's rows (turns,
              // approvals, rules, status) and memberships, and frees its handle.
              yield* sql`DELETE FROM conversations WHERE bot_id = ${botId}`
              yield* sql`DELETE FROM accounts WHERE id = ${botId}`
            }),
          )
          .pipe(Effect.orDie)
        const t = yield* now
        for (const c of chats)
          yield* events.publish([me], { _tag: "HomeRowRemoved", conversationId: c.id as ConversationId, groupId: null })
        for (const g of dedupe(groups.map((x) => x.groupId)))
          yield* events.publish(people, {
            _tag: "MemberChanged",
            member: { groupId: g as GroupId, memberId: asMember(botId), role: "member", joinedAt: t, roleIds: [] },
            removed: true,
          })
      })

      return BotService.of({ load, list, create, update, remove, openChat, setStatus, audience, requireOwner })
    }),
  )
}
