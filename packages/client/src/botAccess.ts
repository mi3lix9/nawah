// Bot access for views on any platform (SPEC permissions §C): who may use a Bot, requests to its owner and Activity.
// Each action is a call that answers a store update, so a platform applies it the way it applies any other
// (`update(s => apply(s))`). The server decides every rule; these only keep what it sent.
import {
  CAPABILITY_BOT_RECIPES,
  type BotActivityItem,
  type BotGrant,
  type BotId,
  type BotRequest,
  type BotRequestId,
  type BotRunner,
  type BotStatus,
  type Connector,
  type ConnectorId,
  type GrantLevel,
  type GrantSubjectKind,
  type InboxItem,
  type ModelSelection,
  type RequestAnswer,
  type RuntimeMode,
  type T3ProjectId,
} from "@nawah/contracts"
import { Effect } from "effect"
import type { Call, ClientFailure } from "./NawahClient.ts"
import type { Store } from "./store.ts"

export type StoreUpdate = (store: Store) => Store

/** People and Groups with a level on the Bot, as last loaded. */
export const botGrantsOf = (store: Store, botId: string): ReadonlyArray<BotGrant> => store.botGrants[botId] ?? []

/** The Bot's Activity, newest first, as far as pages were loaded. */
export const botActivityOf = (store: Store, botId: string): ReadonlyArray<BotActivityItem> =>
  store.botActivity[botId] ?? []

/** Open requests to use one of my Bots (the owner's Inbox shows them next to approvals). Filled by `loadRequests`, which an app calls after bootstrap and when an Inbox item of kind `bot-request` arrives. */
export const openBotRequests = (store: Store): ReadonlyArray<BotRequest> =>
  store.botRequests.filter((r) => r.state === "open")

/** The Inbox items that are requests, newest first. */
export const requestInboxItems = (store: Store): ReadonlyArray<InboxItem> =>
  store.inbox.filter((i) => i.kind === "bot-request")

/** The request an Inbox item is about, while it is loaded and still open. */
export const requestOfItem = (store: Store, item: InboxItem): BotRequest | null =>
  store.botRequests.find((r) => r.id === item.requestId && r.state === "open") ?? null

const replaceBy = <A>(list: ReadonlyArray<A>, next: A, same: (a: A) => boolean): ReadonlyArray<A> =>
  list.some(same) ? list.map((a) => (same(a) ? next : a)) : [...list, next]

const sameSubject = (kind: GrantSubjectKind, subjectId: string) => (g: BotGrant) =>
  g.subjectKind === kind && g.subjectId === subjectId

export const loadGrants = (call: Call, botId: BotId): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(call("bots.grants", { botId }), (grants): StoreUpdate => (s) => ({
    ...s,
    botGrants: { ...s.botGrants, [botId]: grants },
  }))

export const setGrant = (
  call: Call,
  botId: BotId,
  subjectKind: GrantSubjectKind,
  subjectId: string,
  level: GrantLevel,
): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(call("bots.setGrant", { botId, subjectKind, subjectId, level }), (grant): StoreUpdate => (s) => ({
    ...s,
    botGrants: {
      ...s.botGrants,
      [botId]: replaceBy(botGrantsOf(s, botId), grant, sameSubject(subjectKind, subjectId)),
    },
  }))

export const removeGrant = (
  call: Call,
  botId: BotId,
  subjectKind: GrantSubjectKind,
  subjectId: string,
): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(call("bots.removeGrant", { botId, subjectKind, subjectId }), (): StoreUpdate => (s) => ({
    ...s,
    botGrants: {
      ...s.botGrants,
      [botId]: botGrantsOf(s, botId).filter((g) => !sameSubject(subjectKind, subjectId)(g)),
    },
  }))

export const loadRequests = (call: Call): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(call("bots.requests", {}), (requests): StoreUpdate => (s) => ({ ...s, botRequests: requests }))

/** Answers a request; it leaves the open list, and a person grant ("always") shows once grants are loaded again. */
export const answerRequest = (
  call: Call,
  requestId: BotRequestId,
  answer: RequestAnswer,
): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(call("bots.answerRequest", { requestId, answer }), (answered): StoreUpdate => (s) => ({
    ...s,
    botRequests: s.botRequests.filter((r) => r.id !== answered.id),
    inbox: s.inbox.map((i) =>
      i.requestId === answered.id && i.readAt === null ? { ...i, readAt: answered.decidedAt } : i,
    ),
  }))

export const ACTIVITY_PAGE = 30

/** The first page of the Bot's Activity (newest first). */
export const loadActivity = (call: Call, botId: BotId): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(call("bots.activity", { botId, before: null, limit: ACTIVITY_PAGE }), (page): StoreUpdate => (s) => ({
    ...s,
    botActivity: { ...s.botActivity, [botId]: page },
  }))

/** The page after the last item loaded: pass its `startedAt` as `before`. */
export const loadMoreActivity = (call: Call, botId: BotId, before: number): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(call("bots.activity", { botId, before, limit: ACTIVITY_PAGE }), (page): StoreUpdate => (s) => ({
    ...s,
    botActivity: { ...s.botActivity, [botId]: mergeActivity(botActivityOf(s, botId), page) },
  }))

const mergeActivity = (
  have: ReadonlyArray<BotActivityItem>,
  page: ReadonlyArray<BotActivityItem>,
): ReadonlyArray<BotActivityItem> => {
  const known = new Set(have.map((a) => a.turnId))
  return [...have, ...page.filter((a) => !known.has(a.turnId))].sort((a, b) => b.startedAt - a.startedAt)
}

// ---- Runners: Bots on my own computer (SPEC permissions §D) ---------------------------------------------

/** My setup to run the Bot on my computer, null when I have none or it isn't loaded. */
export const myRunnerOf = (store: Store, botId: string): BotRunner | null => store.runners[botId] ?? null

/**
 * The state to show on the Bot's avatar for me: my own computer's while I run the Bot there (in my own Bot Chat), else
 * the owner's computer's. A person who set up a runner and has no turn yet sees it idle, or off when it is offline.
 */
export const botStateFor = (store: Store, botId: string): BotStatus | null => {
  const runner = store.runners[botId]
  if (runner) {
    const live = store.runnerStatus[botId]
    if (live) return live
    return { botId: runner.botId, state: runner.online ? "idle" : "off", detail: null }
  }
  return store.botStatus[botId] ?? null
}

/** The computers of mine that can run a Bot's recipe (the picker for "Run on my computer"). */
export const recipeCapableConnectors = (store: Store): ReadonlyArray<Connector> =>
  store.connectors.filter((c) => c.capabilities.includes(CAPABILITY_BOT_RECIPES))

export const loadRunner = (call: Call, botId: BotId): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(call("bots.myRunner", { botId }), (runner): StoreUpdate => (s) => ({
    ...s,
    runners: { ...s.runners, [botId]: runner },
  }))

export const setRunner = (
  call: Call,
  input: {
    readonly botId: BotId
    readonly connectorId: ConnectorId
    /** null: the Bot's own folder. */
    readonly projectId: T3ProjectId | null
    /** null: the Bot's model when the computer has it. */
    readonly model: ModelSelection | null
    readonly runtimeMode: RuntimeMode
  },
): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(call("bots.setRunner", input), (runner): StoreUpdate => (s) => ({
    ...s,
    runners: { ...s.runners, [input.botId]: runner },
  }))

export const removeRunner = (call: Call, botId: BotId): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(call("bots.removeRunner", { botId }), (): StoreUpdate => (s) => {
    const { [botId]: _gone, ...runnerStatus } = s.runnerStatus
    return { ...s, runners: { ...s.runners, [botId]: null }, runnerStatus }
  })

/** "Set up @bot on your computer" notices carry this `ref`: the client shows a button that opens the runner card. */
export const RUNNER_SETUP_REF = "runner-setup"
