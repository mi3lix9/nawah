import { type ChatRef, Invalid, type MuteExceptions, type PersonId } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"

/** Until someone chooses: mentions pass a muted Group or Channel; a muted Chat or Bot Chat is quiet. */
export const mentionsByDefault = (chatKind: string): boolean => chatKind !== "chat" && chatKind !== "bot-chat"

/** What still notifies me in a chat I muted (specs/bot-summaries/PUSH.md). Kept when the mute ends. */
export class MuteExceptionsService extends Context.Service<
  MuteExceptionsService,
  {
    /** Invalid when the chat isn't one of mine. A Room has none of its own: its Group does. */
    get(me: PersonId, chat: ChatRef): Effect.Effect<MuteExceptions, Invalid>
    set(me: PersonId, exceptions: MuteExceptions): Effect.Effect<MuteExceptions, Invalid>
  }
>()("@nawah/server/push/MuteExceptionsService") {
  static readonly layer = Layer.effect(
    MuteExceptionsService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient

      /** The kind of a chat I can mute: a Chat, Bot Chat, Channel or Group of mine. */
      const kindOf = Effect.fnUntraced(function* (me: PersonId, chat: ChatRef) {
        const [row] = yield* (
          chat._tag === "Group"
            ? sql<{ kind: string }>`
                SELECT 'group' AS kind FROM group_members WHERE member_id = ${me} AND group_id = ${chat.id}`
            : sql<{ kind: string }>`
                SELECT c.kind FROM conversations c WHERE c.id = ${chat.id} AND (
                  (c.kind IN ('chat', 'bot-chat')
                    AND EXISTS (SELECT 1 FROM participants p WHERE p.conversation_id = c.id AND p.member_id = ${me}))
                  OR (c.kind = 'channel'
                    AND EXISTS (SELECT 1 FROM channel_members cm WHERE cm.channel_id = c.channel_id AND cm.member_id = ${me})))`
        ).pipe(Effect.orDie)
        if (!row) return yield* new Invalid({ message: "That chat isn't in your list" })
        return row.kind
      })

      const get = Effect.fn("MuteExceptionsService.get")(function* (me: PersonId, chat: ChatRef) {
        const kind = yield* kindOf(me, chat)
        const column = sql(chat._tag === "Group" ? "group_id" : "conversation_id")
        const [row] = yield* sql<{ mentions: boolean; aboutMe: boolean; words: string }>`
          SELECT mentions, about_me, words FROM mute_exceptions WHERE person_id = ${me} AND ${column} = ${chat.id}`.pipe(
          Effect.orDie,
        )
        return { chat, ...(row ?? { mentions: mentionsByDefault(kind), aboutMe: false, words: "" }) }
      })

      const set = Effect.fn("MuteExceptionsService.set")(function* (me: PersonId, e: MuteExceptions) {
        yield* kindOf(me, e.chat)
        const column = sql(e.chat._tag === "Group" ? "group_id" : "conversation_id")
        const words = e.words.trim()
        yield* sql`
          INSERT INTO mute_exceptions (person_id, ${column}, mentions, about_me, words)
          VALUES (${me}, ${e.chat.id}, ${e.mentions}, ${e.aboutMe}, ${words})
          ON CONFLICT (person_id, ${column}) DO UPDATE SET mentions = EXCLUDED.mentions, about_me = EXCLUDED.about_me,
            words = EXCLUDED.words`.pipe(Effect.orDie)
        return { ...e, words }
      })

      return MuteExceptionsService.of({ get, set })
    }),
  )
}
