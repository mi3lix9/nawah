import { Effect, Schema } from "effect"
import { OutsideHttp, OutsideHttpError } from "./OutsideHttp.ts"

/** Telegram's Bot API (https://core.telegram.org/bots/api), the three calls a Connection needs. */
const API = "https://api.telegram.org"

const Envelope = Schema.Struct({
  ok: Schema.Boolean,
  result: Schema.optionalKey(Schema.Unknown),
  description: Schema.optionalKey(Schema.String),
})

const Me = Schema.Struct({ id: Schema.Number, username: Schema.optionalKey(Schema.String) })

const Chat = Schema.Struct({ id: Schema.Number })
const From = Schema.Struct({
  id: Schema.Number,
  is_bot: Schema.optionalKey(Schema.Boolean),
  first_name: Schema.optionalKey(Schema.String),
  last_name: Schema.optionalKey(Schema.String),
  username: Schema.optionalKey(Schema.String),
})
export const TelegramUpdate = Schema.Struct({
  update_id: Schema.Number,
  message: Schema.optionalKey(
    Schema.Struct({
      message_id: Schema.Number,
      chat: Chat,
      from: Schema.optionalKey(From),
      text: Schema.optionalKey(Schema.String),
      caption: Schema.optionalKey(Schema.String),
    }),
  ),
})
export type TelegramUpdate = typeof TelegramUpdate.Type

const call = <S extends Schema.Top>(token: string, method: string, json: unknown, result: S, timeoutMs?: number) =>
  Effect.gen(function* () {
    const http = yield* OutsideHttp
    const raw = yield* http.request({
      method: "POST",
      url: `${API}/bot${token}/${method}`,
      json,
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    })
    const unexpected = () => new OutsideHttpError({ reason: "Telegram answered something unexpected", status: null })
    const envelope = yield* Schema.decodeUnknownEffect(Envelope)(raw).pipe(Effect.mapError(unexpected))
    if (!envelope.ok || envelope.result === undefined)
      return yield* new OutsideHttpError({
        reason: envelope.description ?? "Telegram refused the request",
        status: null,
      })
    return yield* Schema.decodeUnknownEffect(result)(envelope.result).pipe(Effect.mapError(unexpected))
  })

/** Checks the token: the bot's @username. */
export const getMe = (token: string) =>
  call(token, "getMe", {}, Me).pipe(
    Effect.map((me) => (me.username ? `@${me.username}` : `bot ${me.id}`)),
    Effect.mapError((e) =>
      e.status === 401 || e.status === 404
        ? new OutsideHttpError({ reason: "Telegram doesn't know this bot token", status: e.status })
        : e,
    ),
  )

/** New messages since `offset`, waiting up to `timeoutSeconds` for one (a long poll). */
export const getUpdates = (token: string, offset: number, timeoutSeconds: number) =>
  call(
    token,
    "getUpdates",
    { offset, timeout: timeoutSeconds, allowed_updates: ["message"] },
    Schema.Array(TelegramUpdate),
    (timeoutSeconds + 10) * 1000,
  )

export const sendMessage = (token: string, chatId: string, text: string) =>
  call(token, "sendMessage", { chat_id: chatId, text }, Schema.Struct({ message_id: Schema.Number }))
