import type { BotId, ConnectorId, TurnId } from "@nawah/contracts"
import { Effect } from "effect"
import { botThreadOfTurn, readsHere } from "./mcp.ts"
import { byTool, type BotEndpoint } from "./tools.ts"

// Which of Nawah's own tools run without the provider's approval card (specs/bot-model/SPEC.md §1 "Nawah's own tools").
// This decides only the card: what a turn may do is checked on every call, by mcp.ts and the endpoint itself.

/**
 * - `none`: it only ends or reports on its own turn, or this server checks all it does (level, gates, team and rate limits).
 * - `here`: it reads. No card inside the place the turn answers in, or in the owner's own Bot Chat; elsewhere it asks,
 *   because the answer may tell people there what they can't see.
 * - `ask`: it changes something or posts.
 */
export type Card = "none" | "here" | "ask"

/** The type insists that a new endpoint is placed. */
const ENDPOINT_CARDS: Record<BotEndpoint, Card> = {
  "people.search": "none",
  "home.list": "here",
  "conversations.get": "here",
  "messages.list": "here",
  "messages.search": "here",
  "threads.list": "here",
  "threads.inConversation": "here",
  "groups.get": "here",
  "groups.members": "here",
  "roles.list": "here",
  "messages.send": "ask",
  "messages.edit": "ask",
  "messages.delete": "ask",
  "messages.react": "ask",
  "messages.pin": "ask",
  "polls.vote": "ask",
  "polls.close": "ask",
  "todos.mark": "ask",
  "threads.rename": "ask",
  "threads.setTags": "ask",
  "threads.close": "ask",
  "threads.reopen": "ask",
  "groups.update": "ask",
  "groups.createSection": "ask",
  "groups.updateSection": "ask",
  "groups.createRoom": "ask",
  "groups.updateRoom": "ask",
  "groups.createInvite": "ask",
  "groups.removeMember": "ask",
  "groups.ban": "ask",
  "groups.unban": "ask",
  "roles.assign": "ask",
  "roles.unassign": "ask",
}

const OTHER_CARDS = new Map<string, Card>([
  ["nawah_context", "none"],
  ["bots_roster", "none"],
  // Its post goes in the turn's own Thread, like the reply, and only as far as the turn's level and the team's limits.
  ["bots_ask", "none"],
  ["wake_done", "none"],
  // One place's notes, its own.
  ["notes_read", "none"],
  // The Approval it asks for is the card.
  ["approvals_request", "none"],
  ["automations_list", "here"],
  ["automations_create", "ask"],
  ["automations_cancel", "ask"],
  ["notes_write", "ask"],
  // The connector's own: it takes a file off the computer.
  ["media_upload", "ask"],
])

/** A tool nobody placed asks. */
export const cardOf = (tool: string): Card => {
  const tag = byTool.get(tool)
  return (tag ? ENDPOINT_CARDS[tag] : OTHER_CARDS.get(tool)) ?? "ask"
}

/**
 * This call of one of our tools, waiting for the provider's approval in a turn on this computer, needs none. Anything
 * that isn't certain asks.
 */
export const needsNoCard = (
  connectorId: ConnectorId,
  botId: BotId,
  turnId: TurnId,
  call: { readonly name: string; readonly input: unknown },
) => {
  const card = cardOf(call.name)
  if (card === "ask") return Effect.succeed(false)
  return botThreadOfTurn(connectorId, turnId).pipe(
    Effect.flatMap((thread) =>
      thread === null || thread.botId !== botId || !thread.inFlight
        ? Effect.succeed(false)
        : card === "none"
          ? Effect.succeed(true)
          : readsHere(thread, call.name, call.input),
    ),
    Effect.catchCause((cause) => Effect.as(Effect.logError("Nawah tool card check failed", cause), false)),
  )
}
