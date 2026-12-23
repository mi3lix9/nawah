// Where a Bot can be used, for views on any platform (specs/bot-model/SPEC.md §2): the kinds, what a switch takes away,
// a Group's Bots and the notes of each place. Each action is a call that answers a store update, like botAccess.ts.
import type {
  AutomationTarget,
  Bot,
  BotId,
  BotKind,
  BotKindChanges,
  GroupBot,
  GroupId,
  RuntimeMode,
} from "@nawah/contracts"
import { Effect } from "effect"
import { withNotes } from "./agents.ts"
import type { StoreUpdate } from "./botAccess.ts"
import type { Call, ClientFailure } from "./NawahClient.ts"
import { can } from "./permissions.ts"
import { withBotCopy, type GroupView, type Store } from "./store.ts"

/** The order the picker lists them in. */
export const BOT_KINDS: ReadonlyArray<BotKind> = ["me", "group", "everywhere"]

/** What a kind has room for: screens hide the settings it doesn't (the server refuses them). */
export const kindHas = (
  kind: BotKind,
): { readonly botChat: boolean; readonly otherPlaces: boolean; readonly guestMode: boolean } => ({
  botChat: kind !== "group",
  /** Groups and channels it can be added to, and Bot Chats with other people. */
  otherPlaces: kind === "everywhere",
  guestMode: kind === "everywhere",
})

/** The loaded Groups that can be a "group" Bot's home: where I may add a Bot, and where `botId` already is. */
export const homeGroupChoices = (store: Store, botId?: string): ReadonlyArray<GroupView> =>
  Object.values(store.groups).filter(
    (g) => can(g.myPermissions, "AddBots") || g.members.some((m) => m.memberId === botId),
  )

/** The Bot can be in the Group: "me" is in none, a "group" Bot only in its own. */
export const mayJoin = (bot: Pick<Bot, "kind" | "homeGroupId">, groupId: string): boolean =>
  bot.kind === "everywhere" || (bot.kind === "group" && bot.homeGroupId === groupId)

/** The kind part of `bots.create` and `bots.setKind`; null while a "group" Bot has no Group yet. */
export const kindFields = (
  kind: BotKind,
  homeGroupId: GroupId | null,
): { readonly kind: BotKind; readonly homeGroupId: GroupId | null } | null =>
  kind !== "group" ? { kind, homeGroupId: null } : homeGroupId === null ? null : { kind, homeGroupId }

export type KindFields = NonNullable<ReturnType<typeof kindFields>>

/** What the switch would take away; show it and ask when `losesPlaces`. */
export const loadKindChanges = (
  call: Call,
  botId: BotId,
  fields: KindFields,
): Effect.Effect<BotKindChanges, ClientFailure> => call("bots.kindChanges", { botId, ...fields })

export const losesPlaces = (c: BotKindChanges): boolean =>
  c.myBotChat ||
  c.guestMode ||
  c.otherBotChats > 0 ||
  c.groups.length > 0 ||
  c.channels.length > 0 ||
  c.automations.length > 0

/** The Groups, chats and automations it changes arrive as live events. */
export const setBotKind = (call: Call, botId: BotId, fields: KindFields): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(
    call("bots.setKind", { botId, ...fields }),
    (bot): StoreUpdate =>
      (s) =>
        withBotCopy(s, bot),
  )

/**
 * Where a new automation of the Bot posts: its Bot Chat, or a "group" Bot's default room (its Group's oldest one, a
 * chat room first). null: that Group isn't loaded, or has no room I see.
 */
export const defaultAutomationTarget = (store: Store, bot: Bot): AutomationTarget | null => {
  if (bot.kind !== "group") return { _tag: "bot-chat" }
  // Room ids sort by when they were made.
  const [first] = [...(store.groups[bot.homeGroupId ?? ""]?.rooms ?? [])].sort(
    (a, b) => Number(a.room.kind !== "chat") - Number(b.room.kind !== "chat") || (a.room.id < b.room.id ? -1 : 1),
  )
  return first ? { _tag: "conversation", conversationId: first.room.conversationId } : null
}

// ---- A Group's Bots, for its admins --------------------------------------------------------------------

/** The Group's Bots; undefined until `loadGroupBots`, which needs `ManageBots` there. */
export const groupBotsOf = (store: Store, groupId: string): ReadonlyArray<GroupBot> | undefined =>
  store.groupBots[groupId]

export const loadGroupBots = (call: Call, groupId: GroupId): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(call("bots.inGroup", { groupId }), (bots): StoreUpdate => (s) => ({
    ...s,
    groupBots: { ...s.groupBots, [groupId]: bots },
  }))

/** The most the Bot may do in the Group, whoever asks; null: no limit. */
export const limitGroupBot = (
  call: Call,
  bot: GroupBot,
  limitMode: RuntimeMode | null,
): Effect.Effect<StoreUpdate, ClientFailure> =>
  call("bots.setPlace", { botId: bot.botId, groupId: bot.groupId, patch: { limitMode } }).pipe(
    // The modes it runs in come from the server again.
    Effect.andThen(loadGroupBots(call, bot.groupId)),
  )

// ---- Notes per place -----------------------------------------------------------------------------------

/** Where `agentNotes` keeps a place's notes: the Bot's id for its Bot Chat, with the Group's for a Group. */
export const notesKey = (botId: string, groupId: string | null = null): string =>
  groupId === null ? botId : `${botId} ${groupId}`

/** undefined until `loadNotes`. */
export const notesOf = (store: Store, botId: string, groupId: string | null = null): string | undefined =>
  store.agentNotes[notesKey(botId, groupId)]

export const loadNotes = (
  call: Call,
  botId: BotId,
  groupId: GroupId | null,
): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(
    call("agents.notes", { botId, ...(groupId === null ? {} : { groupId }) }),
    (notes): StoreUpdate =>
      (s) =>
        withNotes(s, notesKey(botId, groupId), notes),
  )

export const saveNotes = (
  call: Call,
  botId: BotId,
  groupId: GroupId | null,
  notes: string,
): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.as(call("agents.setNotes", { botId, notes, ...(groupId === null ? {} : { groupId }) }), (s: Store) =>
    withNotes(s, notesKey(botId, groupId), notes),
  )
