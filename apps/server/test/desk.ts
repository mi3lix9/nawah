import type { BotId, MemberId, MessageId, Person, TurnId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { Bot } from "../src/bots/Bot.ts"
import { ConnectionService } from "../src/connections/ConnectionService.ts"
import { OutsideInbox } from "../src/connections/OutsideInbox.ts"
import { Conversation } from "../src/conversations/Conversation.ts"
import { authenticate, handleMcp } from "../src/mcp/mcp.ts"
import { until, waitFor } from "./bots.ts"
import { connect } from "./connections.ts"
import { flush } from "./support.ts"
import { done, teamWorld, turnRow } from "./teams.ts"

export const scopeWorld = Effect.gen(function* () {
  const w = yield* teamWorld
  const sql = yield* SqlClient.SqlClient
  /** Runs `act`, answers what the computer was sent for it. */
  const started = (act: Effect.Effect<unknown, unknown, any>, fake = w.fake) =>
    Effect.gen(function* () {
      const n = fake.starts().length
      yield* act
      yield* until(
        () => fake.starts().length,
        (k) => k === n + 1,
      )
      const start = fake.starts()[n]!
      const [row] = yield* waitFor(
        sql<{ t3: string | null }>`SELECT t3_thread_id AS t3 FROM bot_turns WHERE id = ${start.turnId}`,
        (r) => r[0]?.t3 != null,
      )
      return { ...start, t3: row!.t3! }
    }) as Effect.Effect<ReturnType<typeof w.fake.starts>[number] & { t3: string }>
  const finish = (botId: BotId, turnId: string, text: string) =>
    Effect.gen(function* () {
      yield* (yield* Bot.client)(botId).TurnEvent({ event: done(text)(turnId as TurnId) })
      yield* waitFor(turnRow(turnId), (r) => r?.endedAt != null)
      yield* flush
    })
  const say = (who: Pick<Person, "id">, body: string, root: MessageId | null = null, internal = false) =>
    Effect.flatMap(Conversation.client, (client) =>
      client(w.cid).Send({
        conversationId: w.cid,
        authorId: who.id,
        body,
        clientId: null,
        threadRootId: root,
        alsoSentToRoom: false,
        ...(internal ? { visibility: "internal" as const } : {}),
      }),
    )
  return { ...w, sql, started, finish, say }
})
export type ScopeWorld = Effect.Success<typeof scopeWorld>

let ids = 0
export const call = (w: ScopeWorld, t3: string, name: string, args: Record<string, unknown>) =>
  Effect.gen(function* () {
    const auth = yield* authenticate(w.token, t3, false)
    const r = (yield* handleMcp(auth!.thread, {
      jsonrpc: "2.0",
      id: ++ids,
      method: "tools/call",
      params: { name, arguments: args },
    })) as { result: { content?: Array<{ text: string }>; isError?: boolean } }
    return { isError: r.result.isError === true, text: r.result.content?.[0]?.text ?? "" }
  })

/** A web chat in the room; `a` answers replies. */
export const desk = Effect.gen(function* () {
  const w = yield* scopeWorld
  yield* w.sql`UPDATE bots SET reply_in = 'mention-or-reply' WHERE id = ${w.a.id}`
  const conn = yield* connect(w.owner.id, w.group.id, w.room.id, "web-chat")
  const visit = (key: string, text: string) =>
    Effect.flatMap(OutsideInbox, (inbox) =>
      inbox.receive(conn.id, {
        externalId: `visitor:${key}`,
        address: "Web visitor",
        name: `Visitor ${key}`,
        text,
        threadKey: `visitor:${key}`,
      }),
    )
  const rootOf = (turnId: string) =>
    Effect.map(
      w.sql<{ root: MessageId }>`SELECT thread_root_id AS root FROM bot_turns WHERE id = ${turnId}`,
      (r) => r[0]!.root,
    )
  const replyOf = (turnId: string) =>
    Effect.map(
      w.sql<{ visibility: string; via: string | null }>`
        SELECT m.visibility, m.via FROM bot_turns t JOIN messages m ON m.id = t.reply_message_id WHERE t.id = ${turnId}`,
      (r) => r[0]!,
    )
  const setOwner = (root: MessageId, member: string) =>
    Effect.flatMap(ConnectionService, (c) => c.setOwner(w.owner.id, w.cid, root, member as MemberId))
  return { ...w, conn, visit, rootOf, replyOf, setOwner }
})
