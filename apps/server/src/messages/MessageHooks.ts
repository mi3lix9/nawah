import type { Conversation, Message } from "@nawah/contracts"
import { Context, Effect } from "effect"

/** Seam the Conversation entity calls after every committed send. `bots/BotHooks.ts` implements it. */
export class MessageHooks extends Context.Service<
  MessageHooks,
  { afterSend(message: Message, conversation: Conversation): Effect.Effect<void> }
>()("@nawah/server/messages/MessageHooks") {}
