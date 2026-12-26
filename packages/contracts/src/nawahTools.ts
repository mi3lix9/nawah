import { Schema } from "effect"

/**
 * Every tool Nawah gives a Bot's agent (apps/server/src/mcp, `media_upload` in the connector). A new one must be added
 * here: the server's table of cards and the app's words are records over this list, so both insist on it.
 */
export const NAWAH_TOOLS = [
  "nawah_context",
  "home_list",
  "people_search",
  "conversations_get",
  "messages_list",
  "messages_search",
  "messages_send",
  "messages_edit",
  "messages_delete",
  "messages_react",
  "pin_message",
  "unpin_message",
  "polls_vote",
  "polls_close",
  "todos_mark",
  "threads_list",
  "threads_inConversation",
  "threads_rename",
  "threads_setTags",
  "threads_close",
  "threads_reopen",
  "groups_get",
  "groups_members",
  "groups_update",
  "groups_createSection",
  "groups_updateSection",
  "groups_createRoom",
  "groups_updateRoom",
  "groups_createInvite",
  "groups_removeMember",
  "groups_ban",
  "groups_unban",
  "roles_list",
  "roles_assign",
  "roles_unassign",
  "bots_roster",
  "bots_ask",
  "automations_list",
  "automations_create",
  "automations_cancel",
  "wake_done",
  "notes_read",
  "notes_write",
  "avatar_set",
  "approvals_request",
  "media_upload",
] as const
export type NawahTool = (typeof NAWAH_TOOLS)[number]
export const isNawahTool = (name: string): name is NawahTool => (NAWAH_TOOLS as ReadonlyArray<string>).includes(name)

/** The title of a step that is a call of one of our tools, by the connector: "Nawah: messages_send" (step kind "tool"). */
export const NAWAH_STEP = "Nawah: "

/** What an id in an action names, as the Bot's owner may see it. The names and texts are other people's words. */
export const ActionName = Schema.Struct({
  /** "room", "channel", "chat", "bot-chat", "group", "section", "person", "message", "role", "option", … Open: more may come. */
  kind: Schema.String,
  name: Schema.String,
  /** The Group it is in; for a message, where it is. */
  inside: Schema.optionalKey(Schema.String),
  /** A message's whole text. */
  text: Schema.optionalKey(Schema.String),
  /** What a role may do (`Permission` names). */
  permissions: Schema.optionalKey(Schema.Array(Schema.String)),
})
export type ActionName = typeof ActionName.Type

/**
 * A call of one of Nawah's own tools that waits for its owner: exactly the arguments that will run, and what the ids in
 * them name. The app words it.
 */
export const ApprovalAction = Schema.Struct({
  /** A `NawahTool`, or one this app doesn't know yet. */
  tool: Schema.String,
  input: Schema.Unknown,
  /**
   * By id. null: it names nothing, or nothing the owner can see. What the tool takes from its turn instead of an argument
   * is under "@place" (the turn's conversation), "@notes" (whose notes), "@target" (where an automation posts when left
   * out) and "@zone" (its time zone when left out).
   */
  names: Schema.Record(Schema.String, Schema.NullOr(ActionName)),
})
export type ApprovalAction = typeof ApprovalAction.Type
