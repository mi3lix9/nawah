import {
  type ApprovalAction,
  type BotId,
  type ConnectorId,
  isNawahTool,
  type NawahTool,
  type TurnId,
} from "@nawah/contracts"
import { Effect } from "effect"
import { actionOf } from "./action.ts"
import { botThreadOfTurn, readsHere } from "./mcp.ts"

// Which of Nawah's own tools run without the provider's approval card (specs/bot-model/SPEC.md §1 "Nawah's own tools").
// This decides only the card: what a turn may do is checked on every call, by mcp.ts and the endpoint itself.

/**
 * - `none`: it only ends or reports on its own turn, or this server checks all it does (level, gates, team and rate limits).
 * - `here`: it reads. No card inside the place the turn answers in, or in the owner's own Bot Chat; elsewhere it asks,
 *   because the answer may tell people there what they can't see.
 * - `ask`: it changes something or posts.
 */
export type Card = "none" | "here" | "ask"

/** The type insists that a new tool is placed. */
const CARDS: Record<NawahTool, Card> = {
  people_search: "none",
  home_list: "here",
  conversations_get: "here",
  messages_list: "here",
  messages_search: "here",
  threads_list: "here",
  threads_inConversation: "here",
  groups_get: "here",
  groups_members: "here",
  roles_list: "here",
  messages_send: "ask",
  messages_edit: "ask",
  messages_delete: "ask",
  messages_react: "ask",
  pin_message: "ask",
  unpin_message: "ask",
  polls_vote: "ask",
  polls_close: "ask",
  todos_mark: "ask",
  threads_rename: "ask",
  threads_setTags: "ask",
  threads_close: "ask",
  threads_reopen: "ask",
  groups_update: "ask",
  groups_createSection: "ask",
  groups_updateSection: "ask",
  groups_createRoom: "ask",
  groups_updateRoom: "ask",
  groups_createInvite: "ask",
  groups_removeMember: "ask",
  groups_ban: "ask",
  groups_unban: "ask",
  roles_assign: "ask",
  roles_unassign: "ask",
  nawah_context: "none",
  bots_roster: "none",
  // Its post goes in the turn's own Thread, like the reply, and only as far as the turn's level and the team's limits.
  bots_ask: "none",
  wake_done: "none",
  // One place's notes, its own.
  notes_read: "none",
  // Only how it looks, only when its owner asked, and undone in one tap.
  avatar_set: "none",
  // The Approval it asks for is the card.
  approvals_request: "none",
  automations_list: "here",
  automations_create: "ask",
  automations_cancel: "ask",
  notes_write: "ask",
  // The connector's own: it takes a file off the computer.
  media_upload: "ask",
}

/** A tool nobody placed asks. */
export const cardOf = (tool: string): Card => (isNawahTool(tool) ? CARDS[tool] : "ask")

/**
 * A call of one of our tools waits for the provider's approval in a turn on this computer: "none" when it needs no card,
 * else what the card says it will do. Anything that isn't certain asks; null: not a turn of this Bot here.
 */
export const cardFor = (
  connectorId: ConnectorId,
  botId: BotId,
  turnId: TurnId,
  call: { readonly name: string; readonly input: unknown },
) =>
  Effect.gen(function* () {
    const thread = yield* botThreadOfTurn(connectorId, turnId)
    if (thread === null || thread.botId !== botId || !thread.inFlight) return null
    const card = cardOf(call.name)
    if (card === "none" || (card === "here" && (yield* readsHere(thread, call.name, call.input))))
      return "none" as const
    return yield* actionOf(thread, call)
  }).pipe(
    // Its ids can't be read now: the card shows the arguments, and names nothing.
    Effect.catchCause((cause) =>
      Effect.as(Effect.logError("Nawah tool card failed", cause), {
        tool: call.name,
        input: call.input,
        names: {},
      } satisfies ApprovalAction),
    ),
  )
