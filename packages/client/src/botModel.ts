// A Bot's computer, modes and Group settings for views on any platform (specs/bot-model/SPEC.md §1). Each action is a
// call that answers a store update, like the ones in botAccess.ts.
import {
  CAPABILITY_BOT_RECIPES,
  effectiveGates,
  standInLimit,
  stricterMode,
  supportedMode,
  turnMode,
  type Approval,
  type ApprovalDecision,
  type ApprovalRule,
  type Bot,
  type BotGroupPlace,
  type BotId,
  type Connector,
  type ConnectorId,
  type GateLevel,
  type Gates,
  type GroupId,
  type RuntimeMode,
  type T3Model,
  type T3ProjectId,
} from "@nawah/contracts"
import { Effect } from "effect"
import type { StoreUpdate } from "./botAccess.ts"
import type { Call, ClientFailure } from "./NawahClient.ts"
import { sameId } from "./live.ts"
import { allowedModes, cappedMode, type Ruled } from "./serverRules.ts"
import { withBotCopy, type Store } from "./store.ts"

export { supportedMode }

/** What changed on a Bot: only the keys that did. */
export type BotEdit = Partial<
  Pick<
    Bot,
    | "displayName"
    | "replyIn"
    | "chatMode"
    | "guestAccess"
    | "useAccess"
    | "chatAccess"
    | "levelCaps"
    | "paused"
    | "hideInT3"
    | "soul"
    | "instructions"
    | "runtimeMode"
    | "model"
    | "avatar"
    | "privacyUrl"
    | "websiteUrl"
  >
>

/** What a server from before patches requires in every `bots.update`. */
const REQUIRED = ["displayName", "replyIn", "runtimeMode", "model"] as const

/**
 * `bot` is the Bot as the client has it; answers with the Bot as saved. Only an older server that refuses the patch for a missing field gets the four
 * it requires from there: sent to any other, they could put back what another device just changed.
 */
export const saveBotEdit = (call: Call, bot: Bot, patch: BotEdit): Effect.Effect<Bot, ClientFailure> => {
  const { displayName, replyIn, runtimeMode, model } = bot
  return call("bots.update", { botId: bot.id, ...patch }).pipe(
    Effect.catchTag("ServerOutdated", (e) =>
      REQUIRED.some((key) => e.payload?.includes(`["${key}"]`))
        ? call("bots.update", { botId: bot.id, displayName, replyIn, runtimeMode, model, ...patch })
        : Effect.fail(e),
    ),
  )
}

export const updateBot = (call: Call, bot: Bot, patch: BotEdit): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(
    saveBotEdit(call, bot, patch),
    (next): StoreUpdate =>
      (s) =>
        withBotCopy(s, next),
  )

/**
 * `t3ProjectId` null: the Bot's own folder there. `removedRules` is how many Always-allow rules ended with the move:
 * all of them on another computer, only the prefix rules in another project.
 */
export const moveBot = (
  call: Call,
  botId: BotId,
  connectorId: ConnectorId,
  t3ProjectId: T3ProjectId | null,
): Effect.Effect<{ readonly update: StoreUpdate; readonly removedRules: number }, ClientFailure> =>
  Effect.map(call("bots.move", { botId, connectorId, t3ProjectId }), ({ bot, removedRules }) => ({
    update: (s) => {
      const { [botId]: _ended, ...rules } = s.rules
      return withBotCopy({ ...s, rules }, bot)
    },
    removedRules,
  }))

/** Where a move takes the Bot; `t3ProjectId` null: its own folder there. */
export interface MoveTarget {
  readonly connectorId: string
  readonly t3ProjectId: string | null
}

const placeNow = (bot: Bot): MoveTarget => ({
  connectorId: bot.connectorId,
  t3ProjectId: bot.ownFolder ? null : bot.t3ProjectId,
})

/** It is there already. */
export const isHome = (bot: Bot, to: MoveTarget): boolean =>
  to.connectorId === placeNow(bot).connectorId && to.t3ProjectId === placeNow(bot).t3ProjectId

/** How many of its Always-allow rules a move would end, as the server does it (see `moveBot`). */
export const rulesEndedBy = (bot: Bot, rules: ReadonlyArray<ApprovalRule>, to: MoveTarget): number =>
  isHome(bot, to)
    ? 0
    : to.connectorId === bot.connectorId
      ? rules.filter((r) => r.match === "prefix").length
      : rules.length

// ---- Its computer --------------------------------------------------------------------------------------

/** Where a Bot runs: `computer` null for someone else's ("Runs on <owner>'s computer"), `project` null for its own folder,
 * and for someone else's Bot, whose project only its owner is told. */
export const botHome = (
  store: Store,
  bot: Bot,
): { readonly computer: string | null; readonly project: string | null } => ({
  computer: bot.computerName ?? store.connectors.find((c) => c.id === bot.connectorId)?.name ?? null,
  project: bot.ownFolder ? null : bot.t3ProjectName || null,
})

/** The computers of mine where a Bot can have its own folder. */
export const recipeCapableConnectors = (store: Store): ReadonlyArray<Connector> =>
  store.connectors.filter((c) => c.capabilities.includes(CAPABILITY_BOT_RECIPES))

/** The one computer or project to fill in by itself; null when the person has to choose. */
export const onlyChoice = <A>(choices: ReadonlyArray<A>): A | null => (choices.length === 1 ? choices[0]! : null)

// ---- Modes ---------------------------------------------------------------------------------------------

/**
 * The modes a picker offers for a model (undefined: the project's default, whose provider isn't known): those it has, up
 * to the server owner's highest.
 */
export const offeredModes = (store: Ruled, model: T3Model | undefined): ReadonlyArray<RuntimeMode> =>
  allowedModes(store).filter((mode) => supportedMode(mode, model?.runtimeModes) === mode)

/**
 * What runs when `mode` is picked for a model: the mode itself, or the stand-in the computer uses. Only the owner's own
 * turns go from Auto to Full access, and never above the Group's or the server's limit; anyone else's ask.
 */
export const modeThatRuns = (
  store: Ruled,
  mode: RuntimeMode,
  model: T3Model | undefined,
  asker: "owner" | "others" = "owner",
  limitMode: RuntimeMode | null = null,
): RuntimeMode => {
  const picked = cappedMode(store, stricterMode(mode, limitMode ?? "full-access"))
  const limit = standInLimit(asker === "owner" ? "owner" : "user", limitMode, store.server.rules.botMaxAccess)
  return supportedMode(picked, model?.runtimeModes, limit)
}

/** The model a Bot runs with, for the modes its provider has; undefined: the project's default, or not loaded. */
export const modelOf = (store: Store, bot: Bot): T3Model | undefined =>
  store.models[bot.connectorId]?.find(
    ({ selection }) => selection.instanceId === bot.model?.instanceId && selection.model === bot.model.model,
  )

/** What a turn runs in when I ask and when others do, everything counted in; `place` null: outside any Group's own settings. */
export const modesHere = (
  store: Store,
  bot: Bot,
  place: Pick<BotGroupPlace, "mode" | "memberMode" | "limitMode"> | null,
): { readonly mine: RuntimeMode; readonly others: RuntimeMode } => {
  const as = (level: "owner" | "user") =>
    modeThatRuns(
      store,
      turnMode({
        bot,
        level,
        place,
        outside: false,
        outsidePerson: false,
        serverMax: store.server.rules.botMaxAccess,
      }).mode,
      modelOf(store, bot),
      level === "owner" ? "owner" : "others",
      place?.limitMode ?? null,
    )
  return { mine: as("owner"), others: as("user") }
}

/** The patch of "Ask before…" for one gate; `promise` or `spend` set by hand ends following the mode. */
export const gatePatch = (
  bot: Bot,
  gate: keyof Gates,
  level: GateLevel,
): { readonly gates: Gates; readonly gatesFollowMode: boolean } =>
  gate === "promise" || gate === "spend"
    ? // The other of the two keeps the level the screen showed.
      { gates: { ...effectiveGates(bot, bot.runtimeMode), [gate]: level }, gatesFollowMode: false }
    : { gates: { ...bot.gates, [gate]: level }, gatesFollowMode: bot.gatesFollowMode }

// ---- Settings per Group --------------------------------------------------------------------------------

export type PlacePatch = Partial<Omit<BotGroupPlace, "botId" | "groupId" | "groupName">>

/** The Bot's settings in each Group it is in; undefined until `loadPlaces`. */
export const placesOf = (store: Store, botId: string): ReadonlyArray<BotGroupPlace> | undefined =>
  store.botPlaces[botId]

export const withPlaces = (s: Store, botId: string, places: ReadonlyArray<BotGroupPlace>): Store => ({
  ...s,
  botPlaces: { ...s.botPlaces, [botId]: places },
})

export const withPlace = (s: Store, place: BotGroupPlace): Store =>
  withPlaces(s, place.botId, [
    ...(placesOf(s, place.botId) ?? []).filter((p) => !sameId(p.groupId, place.groupId)),
    place,
  ])

export const loadPlaces = (call: Call, botId: BotId): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(
    call("bots.places", { botId }),
    (places): StoreUpdate =>
      (s) =>
        withPlaces(s, botId, places),
  )

/** Answers with the Bot's settings there as saved. */
export const savePlaceEdit = (
  call: Call,
  botId: BotId,
  groupId: GroupId,
  patch: PlacePatch,
): Effect.Effect<BotGroupPlace, ClientFailure> => call("bots.setPlace", { botId, groupId, patch })

export const setPlace = (
  call: Call,
  botId: BotId,
  groupId: GroupId,
  patch: PlacePatch,
): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(
    savePlaceEdit(call, botId, groupId, patch),
    (place): StoreUpdate =>
      (s) =>
        withPlace(s, place),
  )

/** Members would go from always asking to running commands by themselves: the client asks the owner to confirm, once. */
export const opensToMembers = (place: BotGroupPlace, memberMode: RuntimeMode | null): boolean =>
  memberMode !== null &&
  memberMode !== "approval-required" &&
  (place.memberMode === null || place.memberMode === "approval-required")

/** Where a change lets others do things without asking; `group` null: wherever they can use it. */
export interface Opening {
  readonly group: string | null
  /** What their turns run in there from now on. */
  readonly mode: RuntimeMode
}

/**
 * The places where a change to the Bot (`bot`) or to its settings in one Group (`place`) takes others from always
 * asking to anything more; empty: nothing to confirm. A Group's limit is left out, since its admins may lift it without
 * the owner; so is the owner's own mode for a members' mode picked by hand.
 */
export const opensToOthers = (
  store: Store,
  bot: Bot,
  change: {
    readonly bot?: Partial<Bot>
    readonly place?: { readonly groupId: string; readonly patch: PlacePatch }
  },
): ReadonlyArray<Opening> => {
  if (bot.kind === "me") return []
  const next: Bot = { ...bot, ...change.bot }
  const others = (b: Bot, p: BotGroupPlace | null) => modesHere(store, b, p && { ...p, limitMode: null }).others
  const opened = (
    group: string | null,
    before: BotGroupPlace | null,
    after: BotGroupPlace | null,
  ): ReadonlyArray<Opening> => {
    const mode = others(next, after)
    return others(bot, before) === "approval-required" && mode !== "approval-required" ? [{ group, mode }] : []
  }
  return [
    ...(bot.kind === "everywhere" ? opened(null, null, null) : []),
    ...(placesOf(store, bot.id) ?? []).flatMap((p) => {
      if (change.place && !sameId(change.place.groupId, p.groupId)) return []
      const patch = change.place?.patch ?? {}
      return patch.memberMode && opensToMembers(p, patch.memberMode)
        ? [{ group: p.groupName, mode: patch.memberMode }]
        : opened(p.groupName, p, { ...p, ...patch })
    }),
  ]
}

export type PlaceSetting = "permissions" | "access" | "replies" | "instructions"

/** What the Bot has of its own in a Group; empty: everything is "Same as Bot". The Group's limit isn't the owner's. */
export const customIn = (place: BotGroupPlace): ReadonlyArray<PlaceSetting> => [
  ...(place.mode !== null || place.memberMode !== null ? (["permissions"] as const) : []),
  ...(place.useAccess !== null ? (["access"] as const) : []),
  ...(place.replyIn !== null ? (["replies"] as const) : []),
  ...(place.instructions.trim() !== "" ? (["instructions"] as const) : []),
]

// ---- Approvals -----------------------------------------------------------------------------------------

/**
 * The answers to offer. No Always-allow rule answers for an outside person, for what a Group's or the server's limit
 * holds down, or for what the Bot asked by itself (a gate), so there "always" would promise nothing.
 */
export const approvalChoices = (a: Pick<Approval, "reason" | "similar">): ReadonlyArray<ApprovalDecision> => {
  switch (a.reason) {
    case "gate":
    case "outside":
    case "group-limit":
    case "server-limit":
      return ["allow-once", "deny"]
    default:
      return ["allow-once", "always-allow", ...(a.similar === null ? [] : ["always-allow-similar" as const]), "deny"]
  }
}

/** Where its owner changes what made it ask; null: nothing of theirs did. */
export const approvalSetting = (
  reason: Approval["reason"],
  groupId: string | null,
): { readonly tab: "permissions" | "people" } | { readonly tab: "groups"; readonly groupId: string } | null => {
  switch (reason) {
    case "mode":
    case "member-mode":
    case "group-limit":
      return groupId !== null
        ? { tab: "groups", groupId }
        : { tab: reason === "member-mode" ? "people" : "permissions" }
    case "outside":
    case "gate":
      return { tab: "permissions" }
    default:
      return null
  }
}
