import type { Conversation, Message } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"

/** Seam for the Bot logic (round 2): the Conversation entity calls it after every committed send. */
export class MessageHooks extends Context.Service<
  MessageHooks,
  { afterSend(message: Message, conversation: Conversation): Effect.Effect<void> }
>()("@nawah/server/messages/MessageHooks") {
  static readonly layer = Layer.succeed(MessageHooks, MessageHooks.of({ afterSend: () => Effect.void }))
}
