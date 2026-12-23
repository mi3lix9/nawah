// A Bot's computer, modes and Group settings for views on any platform (specs/bot-model/SPEC.md §1). Each action is a
// call that answers a store update, like the ones in botAccess.ts.
import {
  CAPABILITY_BOT_RECIPES,
  effectiveGates,
  standInLimit,
  stricterMode,
  supportedMode,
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
    | "soul"
    | "instructions"
    | "runtimeMode"
    | "model"
  >
>

/** What a server from before patches requires in every `bots.update`. */
const REQUIRED = ["displayName", "replyIn", "runtimeMode", "model"] as const

/**
 * `bot` is the Bot as the client has it. Only an older server that refuses the patch for a missing field gets the four
 * it requires from there: sent to any other, they could put back what another device just changed.
 */
export const updateBot = (call: Call, bot: Bot, patch: BotEdit): Effect.Effect<StoreUpdate, ClientFailure> => {
  const { displayName, replyIn, runtimeMode, model } = bot
  return call("bots.update", { botId: bot.id, ...patch }).pipe(
    Effect.catchTag("ServerOutdated", (e) =>
      REQUIRED.some((key) => e.payload?.includes(`["${key}"]`))
        ? call("bots.update", { botId: bot.id, displayName, replyIn, runtimeMode, model, ...patch })
        : Effect.fail(e),
    ),
    Effect.map(
      (next): StoreUpdate =>
        (s) =>
          withBotCopy(s, next),
    ),
  )
}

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

export const setPlace = (
  call: Call,
  botId: BotId,
  groupId: GroupId,
  patch: PlacePatch,
): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(
    call("bots.setPlace", { botId, groupId, patch }),
    (place): StoreUpdate =>
      (s) =>
        withPlace(s, place),
  )

/** Members would go from always asking to running commands by themselves: the client asks the owner to confirm, once. */
export const opensToMembers = (place: BotGroupPlace, memberMode: RuntimeMode | null): boolean =>
  memberMode !== null &&
  memberMode !== "approval-required" &&
  (place.memberMode === null || place.memberMode === "approval-required")
