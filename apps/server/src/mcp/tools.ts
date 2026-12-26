import { MessageId, NawahRpcs, type BotId, type NawahTool, type SessionId, type ToolGroup } from "@nawah/contracts"
import { Effect, Layer, Schema } from "effect"
import { asPerson } from "../util.ts"
import { CurrentPerson } from "../auth/CurrentPerson.ts"
import { handlers } from "../rpc/handlers.ts"

/**
 * The Nawah API endpoints a Bot may call as itself, each with what the agent reads about it.
 * A Bot acts as a member: every endpoint runs its usual membership and role checks with the Bot
 * as `me`, so an admin Bot can do what an admin can and a Bot sees only the chats it is in.
 * To give Bots another endpoint, add its tag here. Left out on purpose: sign-in and sessions,
 * presence, photos (binary), computers, Bots and approvals (the owner's alone), and the event stream.
 */
export const BOT_ENDPOINTS = {
  "home.list": "List the chats, Groups and Bot chats you are in, newest first.",
  "people.search": "Find people by name or handle.",
  "conversations.get": "One conversation you are in: its kind, Group and room, and its members.",
  "messages.list": "Messages of a conversation, newest last. beforeSeq null starts from the newest.",
  "messages.search": "Messages of a conversation whose text has the query, thread replies too, newest first.",
  "messages.send":
    'Post a message as yourself. threadRootId null posts in the main flow; clientId: any new unique string (8-64 chars); resending it returns the first message. body is the text, or the caption of content (then it may be empty); content is optional: {_tag:"media", items} (up to 10; each item is an uploaded file {_tag:"upload", mediaId} or an https image {_tag:"url", url} that Nawah fetches and keeps; upload files first with POST /api/media), or location, contact, poll or todo. stickers is optional: stickers you have seen in messages you can read (their `stickers` and `reactions` carry them), each {stickerId, start, end} over its tags[0] emoji in body; one over the whole body shows big.',
  "messages.edit":
    "Edit a message you wrote. stickers replaces its stickers ([] for none); left out, those whose emoji is still in the text stay.",
  "messages.delete": "Delete a message you wrote (admins: any message in their Group).",
  "polls.vote": "Set your votes in a poll message: optionIds replaces them, [] takes them back.",
  "polls.close": "Close a poll you sent, for good.",
  "todos.mark": "Mark a to-do list item done (done: true) or not.",
  "messages.react":
    "Add (on: true) or remove an emoji reaction, or with stickerId a sticker's (emoji is then its tags[0]).",
  // Seen by agents as `pin_message` and `unpin_message` (see FACES).
  "messages.pin": "Pin or unpin a message for everyone in its chat or thread.",
  "threads.list": "Replies in a thread, by its root message.",
  "threads.inConversation": "Threads of a conversation; closed picks closed or open ones.",
  "threads.rename": "Name a thread (null clears the name).",
  "threads.setTags": "Set a forum Post's tags (ids of its room's tags; its author or whoever manages threads).",
  "threads.close": "Close a thread (its starter, or a Group owner or admin).",
  "threads.reopen": "Reopen a closed thread.",
  "groups.get": "A Group you are in: sections, rooms, members and your own role.",
  "groups.members": "Members of a Group, people and Bots.",
  "groups.update": "Rename a Group (owner or admin).",
  "groups.createSection": "Add a section to a Group (owner or admin).",
  "groups.updateSection": "Rename a section (owner or admin).",
  "groups.createRoom": "Add a room to a Group (owner or admin).",
  "groups.updateRoom": "Change a room's name, topic or icon, or a forum room's tags (owner or admin).",
  "groups.createInvite": "Make an invite link code for a Group (any member).",
  "groups.removeMember": "Remove a member from a Group (owner or admin).",
  "groups.ban":
    "Remove a member from a Group and refuse their return (needs BanMembers; their top role must be below yours).",
  "groups.unban": "Lift a ban (needs BanMembers).",
  "roles.list": "The roles of a Group you are in, @everyone first, with their permissions.",
  "roles.assign": "Give a member a role below your highest one, holding only permissions you hold (needs ManageRoles).",
  "roles.unassign": "Take a role below your highest one from a member (needs ManageRoles).",
} as const satisfies Record<string, string>

export type BotEndpoint = keyof typeof BOT_ENDPOINTS

/**
 * The tool group of every endpoint (SPEC permissions §C "Caps by level"). A turn started by someone but the owner has the
 * groups its level's cap names; a tool outside them isn't listed and a call to it is refused. A new endpoint in
 * `BOT_ENDPOINTS` must be placed here (the type insists). `media_upload` is the HTTP `POST /api/media`, not a tool listed here.
 */
export const BOT_TOOL_GROUPS: Record<BotEndpoint, ToolGroup> = {
  "home.list": "read",
  "people.search": "read",
  "conversations.get": "read",
  "messages.list": "read",
  "messages.search": "read",
  "threads.list": "read",
  "threads.inConversation": "read",
  "groups.get": "read",
  "groups.members": "read",
  "roles.list": "read",
  "messages.send": "send",
  "messages.edit": "send",
  "messages.delete": "send",
  "messages.react": "send",
  "messages.pin": "send",
  "threads.rename": "threads",
  "threads.setTags": "threads",
  "threads.close": "threads",
  "threads.reopen": "threads",
  "polls.vote": "content",
  "polls.close": "content",
  "todos.mark": "content",
  "groups.update": "admin",
  "groups.createSection": "admin",
  "groups.updateSection": "admin",
  "groups.createRoom": "admin",
  "groups.updateRoom": "admin",
  "groups.createInvite": "admin",
  "groups.removeMember": "admin",
  "groups.ban": "admin",
  "groups.unban": "admin",
  "roles.assign": "admin",
  "roles.unassign": "admin",
}

/**
 * Group tools, and who in the turn's Group sees them: any member, or only an owner or admin.
 * A turn outside a Group (a chat, a bot-chat) sees none of them.
 */
export const GROUP_ENDPOINTS: Partial<Record<BotEndpoint, "member" | "admin">> = {
  "groups.get": "member",
  "groups.members": "member",
  "groups.createInvite": "member",
  "groups.update": "admin",
  "groups.createSection": "admin",
  "groups.updateSection": "admin",
  "groups.createRoom": "admin",
  "groups.updateRoom": "admin",
  "groups.removeMember": "admin",
  "groups.ban": "admin",
  "groups.unban": "admin",
  "roles.list": "member",
  "roles.assign": "admin",
  "roles.unassign": "admin",
}

/** MCP tool names allow `[a-zA-Z0-9_-]` only: `messages.send` → `messages_send`. */
type ToolName<T> = T extends `${infer A}.${infer B}` ? `${A}_${B}` : never
export const toolName = <T extends string>(tag: T) => tag.replace(/\./g, "_") as ToolName<T>

/**
 * Endpoints an agent sees as simpler tools of their own: `pin_message` and `unpin_message` are both `messages.pin`
 * with the parts only a person chooses (for everyone, whether to notify) fixed. They are listed under these names
 * instead of the endpoint's.
 */
const FACES = {
  pin_message: {
    tag: "messages.pin",
    description:
      "Pin a message for everyone in its chat or thread, if you may (in a room: the PinMessages permission). notify: also tell the room's members (default false). Pins are standing context for you in later turns.",
    args: Schema.Struct({ messageId: MessageId, notify: Schema.optional(Schema.Boolean) }),
    payload: (a: { messageId: MessageId; notify?: boolean | undefined }) => ({
      messageId: a.messageId,
      pinned: true,
      forEveryone: true,
      notify: a.notify ?? false,
    }),
  },
  unpin_message: {
    tag: "messages.pin",
    description: "Take a message's pin for everyone away, if you may pin there.",
    args: Schema.Struct({ messageId: MessageId }),
    payload: (a: { messageId: MessageId }) => ({
      messageId: a.messageId,
      pinned: false,
      forEveryone: true,
      notify: false,
    }),
  },
} as const

const FACED = new Set<string>(Object.values(FACES).map((f) => f.tag))

/** Every name is a `NawahTool`, so a new endpoint has its card and its words. */
export const byTool: ReadonlyMap<string, BotEndpoint> = new Map<NawahTool, BotEndpoint>([
  ...(Object.keys(BOT_ENDPOINTS) as Array<BotEndpoint>)
    .filter((tag): tag is Exclude<BotEndpoint, "messages.pin"> => !FACED.has(tag))
    .map((tag) => [toolName(tag), tag] as const),
  ...(Object.keys(FACES) as Array<keyof typeof FACES>).map((name) => [name, FACES[name].tag] as const),
])

const rpcOf = (tag: BotEndpoint) => {
  const rpc = NawahRpcs.requests.get(tag)
  if (!rpc) throw new Error(`BOT_ENDPOINTS names ${tag}, which NawahRpcs does not have`)
  return rpc
}

export interface McpTool {
  readonly name: string
  readonly description: string
  readonly inputSchema: unknown
}

/** One JSON Schema for a payload, its `$defs` inlined into the object so MCP clients can read it alone. */
const inputSchemaOf = (tag: BotEndpoint): unknown => {
  const doc = Schema.toJsonSchemaDocument(rpcOf(tag).payloadSchema)
  const defs = doc.definitions as Record<string, unknown>
  const schema = doc.schema as Record<string, unknown>
  // An empty payload (`home.list`) comes out as "anything but null"; MCP wants an object schema.
  if (schema["type"] !== "object") return { type: "object", properties: {}, additionalProperties: false }
  return Object.keys(defs).length === 0 ? schema : { ...schema, $defs: defs }
}

export const faceSchema = (args: Schema.Top): unknown => {
  const doc = Schema.toJsonSchemaDocument(args)
  const defs = doc.definitions as Record<string, unknown>
  const schema = doc.schema as Record<string, unknown>
  return Object.keys(defs).length === 0 ? schema : { ...schema, $defs: defs }
}

/** Built once: the schemas never change while the server runs. */
let catalogue: ReadonlyArray<McpTool> | undefined
export const botTools = (): ReadonlyArray<McpTool> =>
  (catalogue ??= [
    ...(Object.keys(BOT_ENDPOINTS) as Array<BotEndpoint>)
      .filter((tag) => !FACED.has(tag))
      .map((tag) => ({ name: toolName(tag), description: BOT_ENDPOINTS[tag], inputSchema: inputSchemaOf(tag) })),
    ...Object.entries(FACES).map(([name, f]) => ({
      name,
      description: f.description,
      inputSchema: faceSchema(f.args),
    })),
  ])

/** `args` are whole and well-formed for this endpoint. */
export const decodes = (name: string, args: unknown): boolean => {
  const tag = byTool.get(name)
  return (
    tag !== undefined && Schema.decodeUnknownOption(Schema.toCodecJson(rpcOf(tag).payloadSchema))(args)._tag === "Some"
  )
}

export type ToolOutcome =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: string }

export const describe = (e: unknown): string => {
  if (typeof e === "object" && e !== null) {
    const o = e as { _tag?: unknown; message?: unknown; what?: unknown; id?: unknown }
    if (typeof o.message === "string" && o.message.length > 0)
      return typeof o._tag === "string" ? `${o._tag}: ${o.message}` : o.message
    if (o._tag === "NotFound") return `NotFound: ${String(o.what)} ${String(o.id)}`
    if (typeof o._tag === "string") return o._tag
  }
  return String(e)
}

/** Bots without their drawings, at any depth: kilobytes of path that tell an agent nothing. */
const withoutAvatars = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(withoutAvatars)
    : typeof value === "object" && value !== null
      ? Object.fromEntries(
          Object.entries(value).flatMap(([k, v]) =>
            k === "avatar" && "photoUpdatedAt" in value ? [] : [[k, withoutAvatars(v)]],
          ),
        )
      : value

/**
 * Runs one endpoint as the Bot, through the same handlers as a person's socket: decodes `args`
 * with the endpoint's payload schema, and encodes what it answers to JSON. An unknown tool, bad
 * arguments and every API error (Forbidden, NotFound, ...) come back as `ok: false`, never a defect.
 */
export const callBotTool = (botId: BotId, name: string, args: unknown) =>
  Effect.gen(function* () {
    const tag = byTool.get(name)
    if (!tag) return { ok: false, error: `Unknown tool ${name}` } satisfies ToolOutcome
    const rpc = rpcOf(tag)
    const face = FACES[name as keyof typeof FACES]
    const payload = face
      ? yield* Schema.decodeUnknownEffect(Schema.toCodecJson(face.args))(args ?? {}).pipe(
          Effect.map((a) => face.payload(a as never)),
          Effect.mapError((e) => `Invalid arguments: ${e.message}`),
        )
      : yield* Schema.decodeUnknownEffect(Schema.toCodecJson(rpc.payloadSchema))(args ?? {}).pipe(
          Effect.mapError((e) => `Invalid arguments: ${e.message}`),
        )
    const run = Effect.gen(function* () {
      const all = yield* handlers
      const handler = all[tag] as (payload: unknown, options: unknown) => Effect.Effect<unknown, unknown>
      return yield* handler(payload, {})
    }).pipe(
      // The Bot is `me`; it has no sign-in session, and no endpoint in the list reads one.
      Effect.provide(Layer.succeed(CurrentPerson, { personId: asPerson(botId), sessionId: "bot" as SessionId })),
      Effect.scoped,
    )
    const value = yield* run.pipe(Effect.mapError(describe))
    const json = yield* Schema.encodeUnknownEffect(Schema.toCodecJson(rpc.successSchema))(value).pipe(
      Effect.mapError((e) => `Could not encode the answer: ${e.message}`),
    )
    return { ok: true, value: withoutAvatars(json) } satisfies ToolOutcome
  }).pipe(
    Effect.catch((error: string) => Effect.succeed({ ok: false, error } satisfies ToolOutcome)),
    // A defect (database, cluster) is the server's fault, not the agent's: log it, answer a tool error.
    Effect.catchCause((cause) =>
      Effect.logError("Bot tool failed", cause).pipe(
        Effect.as({ ok: false, error: "Internal error in Nawah; try again later." } satisfies ToolOutcome),
      ),
    ),
  )
