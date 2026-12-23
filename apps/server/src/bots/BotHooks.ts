import type { ConnectorId, RoomId } from "@nawah/contracts"
import { Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { makeDispatch } from "../automations/AutomationScheduler.ts"
import { signalGroupEvent } from "../automations/signal.ts"
import { ConnectorRegistry } from "../connectors/ConnectorRegistry.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { MessageHooks } from "../messages/MessageHooks.ts"
import { GroupPermissions } from "../permissions/GroupPermissions.ts"
import { TeamRunService } from "../teams/TeamRunService.ts"
import { Bot } from "./Bot.ts"

/**
 * After a send commits, wakes the Bots it is for (SPEC §8.1, §18.3), and a person's message in a Thread ends its team run. In a room the author needs `UseBots` there
 * (a mention of a Bot is already plain text without it; this covers a reply in a thread the Bot answered in). A Bot's own messages, and any other Bot's, never trigger one here: a Bot's finished reply hands work on through the team run (`TeamRunService`). A guest Bot (not a member) answers only a mention.
 */
export const BotMessageHooks = Layer.effect(
  MessageHooks,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const client = yield* Bot.client
    const conversations = yield* ConversationService
    const registry = yield* ConnectorRegistry
    const permissions = yield* GroupPermissions
    const teams = yield* TeamRunService
    const dispatch = yield* makeDispatch

    return MessageHooks.of({
      afterSend: Effect.fn("BotMessageHooks.afterSend")(function* (message, conversation) {
        // A Bot whose computer is online has the message: its delivered mark moves.
        const bots = yield* sql<{ id: string; connectorId: string }>`
          SELECT b.id, b.connector_id FROM participants p JOIN bots b ON b.id = p.member_id
          WHERE p.conversation_id = ${message.conversationId} AND b.id <> ${message.authorId}`
        yield* Effect.forEach(
          bots,
          (b) =>
            registry
              .isOnline(b.connectorId as ConnectorId)
              .pipe(
                Effect.flatMap((on) =>
                  on ? conversations.advance(b.id, message.conversationId, { deliveredSeq: message.seq }) : Effect.void,
                ),
              ),
          { discard: true },
        )
        if (message.kind !== "text" || !message.authorId.startsWith("p_")) return
        // A person writing in a Thread ends its team run (SPEC bot-platform §4); a later handoff starts a new one.
        if (message.threadRootId !== null)
          yield* teams.personSpoke(message.conversationId, message.threadRootId, message.visibility === "internal")
        // A person's new top-level message (or forum Post) in a room: automations waiting on `new-message`.
        if (conversation.roomId !== null && message.threadRootId === null) {
          const [room] = yield* sql<{ groupId: string }>`SELECT group_id FROM rooms WHERE id = ${conversation.roomId}`
          const queued = room
            ? yield* signalGroupEvent(sql, {
                groupId: room.groupId,
                event: "new-message",
                roomId: conversation.roomId,
                conversationId: message.conversationId,
                threadRootId: message.id,
                reason: "New message",
                payload: message.threadTitle ? `${message.threadTitle}\n\n${message.body}` : message.body,
              })
            : []
          if (queued.length > 0) yield* dispatch.pipe(Effect.ignoreCause, Effect.forkDetach)
        }
        if (conversation.roomId !== null) {
          const perms = yield* permissions.forRoom(conversation.roomId as RoomId, message.authorId)
          if (!perms.includes("UseBots")) return
        }
        const targets = new Set<string>()
        // The Bot's own chat: everything its person says.
        if (conversation.kind === "bot-chat" && conversation.botId) targets.add(conversation.botId)
        for (const m of message.mentions) if (m.memberId.startsWith("b_")) targets.add(m.memberId)
        // A reply in a thread where the Bot already answered, for a Bot set to "mention or reply". Not while a person
        // owns the Thread ("Take over"): then only a mention wakes a Bot there.
        if (message.threadRootId !== null) {
          const rows = yield* sql<{ authorId: string }>`
            SELECT DISTINCT m.author_id FROM messages m JOIN bots b ON b.id = m.author_id
              JOIN conversations c ON c.id = m.conversation_id
              LEFT JOIN bot_places bp ON bp.bot_id = b.id AND bp.group_id = c.group_id
            WHERE (m.thread_root_id = ${message.threadRootId} OR m.id = ${message.threadRootId})
              AND m.kind = 'bot-reply' AND COALESCE(bp.reply_in, b.reply_in) = 'mention-or-reply'
              AND EXISTS (SELECT 1 FROM participants p WHERE p.conversation_id = ${message.conversationId} AND p.member_id = b.id)
              AND NOT EXISTS (SELECT 1 FROM messages r WHERE r.id = ${message.threadRootId} AND r.thread_owner LIKE 'p\_%')`
          for (const r of rows) targets.add(r.authorId)
        }
        yield* Effect.forEach(
          targets,
          (botId) =>
            client(botId)
              .Trigger({ conversationId: message.conversationId, messageId: message.id })
              .pipe(Effect.ignoreCause),
          { discard: true },
        )
      }, Effect.orDie),
    })
  }),
)
