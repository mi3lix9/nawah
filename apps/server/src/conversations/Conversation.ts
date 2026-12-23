import {
  ApiError,
  ConnectionKind,
  ConversationId,
  LinkChoice,
  Message,
  MessageCaption,
  MessageId,
  MessageVisibility,
  NewContent,
  NewPost,
  PersonId,
  StickerId,
  StickerSpan,
} from "@nawah/contracts"
import { Effect, Schema } from "effect"
import { Entity } from "effect/cluster"
import { Rpc } from "effect/rpc"
import { OutsideOutbox } from "../connections/OutsideOutbox.ts"
import { MessageHooks } from "../messages/MessageHooks.ts"
import { MessageService } from "../messages/MessageService.ts"
import { ThreadService } from "../messages/ThreadService.ts"
import { SummaryChanges } from "../summaries/SummaryChanges.ts"
import { ConversationService, toConversation } from "./ConversationService.ts"

const rpc = <const Tag extends string, P extends Schema.Struct.Fields, S extends Schema.Top>(
  tag: Tag,
  payload: P,
  success: S,
) => Rpc.make(tag, { payload, success, error: ApiError })

/**
 * One entity per conversation (key: conversationId). Its handlers run one at a time, so writes to a
 * conversation are serialized (SPEC §8.1): seqs are assigned in order, and the row lock in
 * `MessageService.send` keeps them gapless even if two runners ever overlapped.
 */
export const Conversation = Entity.make("Conversation", [
  rpc(
    "Send",
    {
      conversationId: ConversationId,
      authorId: PersonId,
      body: MessageCaption,
      content: Schema.optionalKey(Schema.NullOr(NewContent)),
      clientId: Schema.NullOr(Schema.String),
      threadRootId: Schema.NullOr(MessageId),
      alsoSentToRoom: Schema.Boolean,
      replyToId: Schema.optionalKey(Schema.NullOr(MessageId)),
      post: Schema.optionalKey(Schema.NullOr(NewPost)),
      topicId: Schema.optionalKey(Schema.NullOr(Schema.String)),
      linkPreview: Schema.optionalKey(LinkChoice),
      visibility: Schema.optionalKey(MessageVisibility),
      stickers: Schema.optionalKey(Schema.Array(StickerSpan)),
      /** Set only by `OutsideInbox`: `authorId` is an outside person (`x_…`) writing in through this kind of Connection. */
      outsideVia: Schema.optionalKey(ConnectionKind),
    },
    Message,
  ),
  /** Serialized in the target, so the copies get consecutive seqs. */
  rpc(
    "Forward",
    {
      actor: PersonId,
      messageIds: Schema.Array(MessageId),
      toConversationId: ConversationId,
      hideSender: Schema.Boolean,
      clientId: Schema.String,
    },
    Schema.Array(Message),
  ),
  rpc(
    "Edit",
    {
      actor: PersonId,
      messageId: MessageId,
      body: MessageCaption,
      stickers: Schema.optionalKey(Schema.Array(StickerSpan)),
    },
    Message,
  ),
  rpc("Delete", { actor: PersonId, messageId: MessageId }, Schema.Void),
  rpc(
    "React",
    {
      actor: PersonId,
      messageId: MessageId,
      emoji: Schema.String,
      on: Schema.Boolean,
      stickerId: Schema.optionalKey(Schema.NullOr(StickerId)),
    },
    Message,
  ),
  /** Serialized with Send, so no reply lands between the delete and the counters reset. */
  rpc("DeleteThread", { actor: PersonId, rootMessageId: MessageId }, Schema.Void),
  rpc("MarkRead", { actor: PersonId, conversationId: ConversationId, seq: Schema.Number }, Schema.Void),
  rpc("MarkDelivered", { actor: PersonId, conversationId: ConversationId, seq: Schema.Number }, Schema.Void),
])

export const ConversationEntityLayer = Conversation.toLayer(
  Effect.gen(function* () {
    const messages = yield* MessageService
    const conversations = yield* ConversationService
    const hooks = yield* MessageHooks
    const threads = yield* ThreadService
    const outbox = yield* OutsideOutbox
    const summaries = yield* SummaryChanges
    /** What summaries said about a message goes with it: whoever saw it is told now. */
    const forget = summaries.drain.pipe(Effect.ignoreCause)
    // After the commit: tell the Bot logic (round 2). A failing hook never fails the send.
    const afterSend = (message: Message) =>
      conversations.require(message.conversationId, message.authorId).pipe(
        Effect.flatMap(({ conversation }) => hooks.afterSend(message, toConversation(conversation))),
        Effect.ignoreCause,
      )
    return Conversation.of({
      // A reply in an outside person's Thread also goes out through its Connection (never failing the send).
      Send: ({ payload }) =>
        messages
          .send({
            ...payload,
            ...(payload.outsideVia ? { outside: true, via: payload.outsideVia } : {}),
          })
          .pipe(
            Effect.tap(afterSend),
            Effect.tap((m) => outbox.afterSend(m).pipe(Effect.ignoreCause)),
          ),
      Forward: ({ payload }) =>
        messages
          .forward(payload.actor, payload.messageIds, payload.toConversationId, payload.hideSender, payload.clientId)
          .pipe(Effect.tap(Effect.forEach(afterSend, { discard: true }))),
      Edit: ({ payload }) =>
        messages.edit(payload.actor, payload.messageId, payload.body, payload.stickers).pipe(Effect.tap(forget)),
      Delete: ({ payload }) => messages.delete(payload.actor, payload.messageId).pipe(Effect.tap(forget)),
      React: ({ payload }) =>
        messages.react(payload.actor, payload.messageId, payload.emoji, payload.on, payload.stickerId),
      DeleteThread: ({ payload }) => threads.delete(payload.actor, payload.rootMessageId).pipe(Effect.tap(forget)),
      MarkRead: ({ payload }) => conversations.markRead(payload.actor, payload.conversationId, payload.seq),
      MarkDelivered: ({ payload }) =>
        conversations.markDelivered(payload.actor, [{ conversationId: payload.conversationId, seq: payload.seq }]),
    })
  }),
  { maxIdleTime: "10 minutes" },
)
