import { Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { MessageHooks } from "../messages/MessageHooks.ts"
import { Bot } from "./Bot.ts"

/**
 * After a send commits, wakes the Bots it is for (SPEC §8.1, §18.3). No permission check: any member of
 * a conversation may mention a Bot in it. A Bot's own messages, and any other Bot's, never trigger one.
 */
export const BotMessageHooks = Layer.effect(
  MessageHooks,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const client = yield* Bot.client

    return MessageHooks.of({
      afterSend: Effect.fn("BotMessageHooks.afterSend")(function* (message, conversation) {
        if (message.kind !== "text" || !message.authorId.startsWith("p_")) return
        const targets = new Set<string>()
        // The Bot's own chat: everything its person says.
        if (conversation.kind === "bot-chat" && conversation.botId) targets.add(conversation.botId)
        for (const m of message.mentions) if (m.memberId.startsWith("b_")) targets.add(m.memberId)
        // A reply in a thread where the Bot already answered, for a Bot set to "mention or reply".
        if (message.threadRootId !== null) {
          const rows = yield* sql<{ authorId: string }>`
            SELECT DISTINCT m.author_id FROM messages m JOIN bots b ON b.id = m.author_id
            WHERE (m.thread_root_id = ${message.threadRootId} OR m.id = ${message.threadRootId})
              AND m.kind = 'bot-reply' AND b.reply_in = 'mention-or-reply'`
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
