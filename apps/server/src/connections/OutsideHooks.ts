import type { BotId, ConnectionId, ConversationId, MemberId, Message, MessageId, RoomId } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"

/** A message from an outside person, stored and published. */
export interface OutsideMessage {
  readonly connectionId: ConnectionId
  readonly roomId: RoomId
  readonly conversationId: ConversationId
  /** The outside person (`x_…`). */
  readonly contactId: MemberId
  /** Their Thread's root. */
  readonly rootMessageId: MessageId
  readonly message: Message
  /** True when this message started the Thread. */
  readonly newThread: boolean
  /** The Bots `OutsideInbox` already woke for it (the Thread's Bot owner, or member Bots that answer replies). */
  readonly wokenBotIds: ReadonlyArray<BotId>
}

/**
 * Seam `OutsideInbox` calls after every message from outside, after the member Bots were woken. The automations
 * slice implements it for `connection` triggers (`automations/AutomationOutsideHooks.ts`, the app's default,
 * specs/bot-platform/SPEC.md §3); `layerNoop` does nothing, for tests that don't need it.
 */
export class OutsideHooks extends Context.Service<
  OutsideHooks,
  { onOutsideMessage(event: OutsideMessage): Effect.Effect<void> }
>()("@nawah/server/connections/OutsideHooks") {
  static readonly layerNoop = Layer.succeed(OutsideHooks, OutsideHooks.of({ onOutsideMessage: () => Effect.void }))
}
