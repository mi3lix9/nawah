// Bot access for views on any platform (SPEC permissions §C): who may use a Bot, requests to its owner and Activity.
// Each action is a call that answers a store update, so a platform applies it the way it applies any other
// (`update(s => apply(s))`). The server decides every rule; these only keep what it sent.
import {
  type Bot,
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
  type Message,
  type ModelSelection,
  type RequestAnswer,
  type RuntimeMode,
  type T3ProjectId,
} from "@nawah/contracts"
import { Effect } from "effect"
import type { Call, ClientFailure } from "./NawahClient.ts"
import type { Store } from "./store.ts"
import { sameId } from "./live.ts"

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

// Pure appliers: what each action does to the store once its call answered. Apps whose updates carry data (the web's
// messages, a Promise session) apply the answer with these.

export const withGrants = (s: Store, botId: string, grants: ReadonlyArray<BotGrant>): Store => ({
  ...s,
  botGrants: { ...s.botGrants, [botId]: grants },
})

export const withGrant = (s: Store, grant: BotGrant): Store => ({
  ...s,
  botGrants: {
    ...s.botGrants,
    [grant.botId]: replaceBy(botGrantsOf(s, grant.botId), grant, sameSubject(grant.subjectKind, grant.subjectId)),
  },
})

export const withoutGrant = (s: Store, botId: string, subjectKind: GrantSubjectKind, subjectId: string): Store => ({
  ...s,
  botGrants: {
    ...s.botGrants,
    [botId]: botGrantsOf(s, botId).filter((g) => !sameSubject(subjectKind, subjectId)(g)),
  },
})

export const withRequests = (s: Store, requests: ReadonlyArray<BotRequest>): Store => ({ ...s, botRequests: requests })

/** An answered request leaves the open list, and its Inbox item reads as read. */
export const withAnswered = (s: Store, answered: BotRequest): Store => ({
  ...s,
  botRequests: s.botRequests.filter((r) => r.id !== answered.id),
  inbox: s.inbox.map((i) =>
    i.requestId === answered.id && i.readAt === null ? { ...i, readAt: answered.decidedAt ?? Date.now() } : i,
  ),
})

/** A page of Activity: the first one (`more` false) replaces what was loaded, a later one is merged in. */
export const withActivity = (s: Store, botId: string, page: ReadonlyArray<BotActivityItem>, more: boolean): Store => ({
  ...s,
  botActivity: { ...s.botActivity, [botId]: more ? mergeActivity(botActivityOf(s, botId), page) : page },
})

/** My runner for the Bot (null: none); removing it also forgets its live state. */
export const withRunner = (s: Store, botId: string, runner: BotRunner | null): Store => {
  if (runner) return { ...s, runners: { ...s.runners, [botId]: runner } }
  const { [botId]: _gone, ...runnerStatus } = s.runnerStatus
  return { ...s, runners: { ...s.runners, [botId]: null }, runnerStatus }
}

/** The next page of grants, after the last one loaded: merged into what is there. */
export const loadMoreGrants = (
  call: Call,
  botId: BotId,
  last: Pick<BotGrant, "createdAt" | "subjectId">,
): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(
    call("bots.grants", { botId, afterCreatedAt: last.createdAt, afterSubjectId: last.subjectId }),
    (page): StoreUpdate =>
      (s) =>
        withGrants(s, botId, [
          ...botGrantsOf(s, botId),
          ...page.filter((g) => !botGrantsOf(s, botId).some(sameSubject(g.subjectKind, g.subjectId))),
        ]),
  )

/** The next page of open requests, older than `before` (the last one loaded's `createdAt`): merged into what is there. */
export const loadMoreRequests = (call: Call, before: number): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(
    call("bots.requests", { before }),
    (page): StoreUpdate =>
      (s) =>
        withRequests(s, [...s.botRequests, ...page.filter((r) => !s.botRequests.some((have) => have.id === r.id))]),
  )

export const loadGrants = (call: Call, botId: BotId): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(
    call("bots.grants", { botId }),
    (grants): StoreUpdate =>
      (s) =>
        withGrants(s, botId, grants),
  )

export const setGrant = (
  call: Call,
  botId: BotId,
  subjectKind: GrantSubjectKind,
  subjectId: string,
  level: GrantLevel,
): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(
    call("bots.setGrant", { botId, subjectKind, subjectId, level }),
    (grant): StoreUpdate =>
      (s) =>
        withGrant(s, grant),
  )

export const removeGrant = (
  call: Call,
  botId: BotId,
  subjectKind: GrantSubjectKind,
  subjectId: string,
): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(
    call("bots.removeGrant", { botId, subjectKind, subjectId }),
    (): StoreUpdate => (s) => withoutGrant(s, botId, subjectKind, subjectId),
  )

export const loadRequests = (call: Call): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(
    call("bots.requests", {}),
    (requests): StoreUpdate =>
      (s) =>
        withRequests(s, requests),
  )

/** Answers a request; it leaves the open list, and a person grant ("always") shows once grants are loaded again. */
export const answerRequest = (
  call: Call,
  requestId: BotRequestId,
  answer: RequestAnswer,
): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(
    call("bots.answerRequest", { requestId, answer }),
    (answered): StoreUpdate =>
      (s) =>
        withAnswered(s, answered),
  )

export const ACTIVITY_PAGE = 30

/** The first page of the Bot's Activity (newest first). */
export const loadActivity = (call: Call, botId: BotId): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(
    call("bots.activity", { botId, before: null, limit: ACTIVITY_PAGE }),
    (page): StoreUpdate =>
      (s) =>
        withActivity(s, botId, page, false),
  )

/** The page after the last item loaded: pass its `startedAt` as `before`. */
export const loadMoreActivity = (call: Call, botId: BotId, before: number): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(
    call("bots.activity", { botId, before, limit: ACTIVITY_PAGE }),
    (page): StoreUpdate =>
      (s) =>
        withActivity(s, botId, page, true),
  )

const mergeActivity = (
  have: ReadonlyArray<BotActivityItem>,
  page: ReadonlyArray<BotActivityItem>,
): ReadonlyArray<BotActivityItem> => {
  const known = new Set(have.map((a) => a.turnId))
  return [...have, ...page.filter((a) => !known.has(a.turnId))].sort((a, b) => b.startedAt - a.startedAt)
}

// ---- Runners: Bots on my own computer (SPEC permissions §D) ---------------------------------------------

/**
 * Who decides an approval card: the server's `deciderId`. A server older than that has none, so fall back to the
 * thread's starter when the Bot runs on people's computers and they aren't the owner, else the owner.
 */
export const approvalDecider = (store: Store, m: Message, ownerId: string | null): string | null => {
  if (m.deciderId) return m.deciderId
  const bot = Object.values(store.conversations)
    .flatMap((c) => c.members.bots)
    .find((b) => (b.bot.id as string) === m.authorId)?.bot
  if (bot && bot.runsOn !== "owner" && m.threadRootId !== null) {
    const root =
      store.messages[m.conversationId]?.find((x) => x.id === m.threadRootId) ??
      store.threads[m.threadRootId]?.find((x) => x.id === m.threadRootId)
    if (root && !root.authorId.startsWith("b_") && root.authorId !== ownerId) return root.authorId
  }
  return ownerId
}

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
  Effect.map(
    call("bots.myRunner", { botId }),
    (runner): StoreUpdate =>
      (s) =>
        withRunner(s, botId, runner),
  )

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
  Effect.map(
    call("bots.setRunner", input),
    (runner): StoreUpdate =>
      (s) =>
        withRunner(s, input.botId, runner),
  )

export const removeRunner = (call: Call, botId: BotId): Effect.Effect<StoreUpdate, ClientFailure> =>
  Effect.map(call("bots.removeRunner", { botId }), (): StoreUpdate => (s) => withRunner(s, botId, null))

/** "Set up @bot on your computer" notices carry this `ref`: the client shows a button that opens the runner card. */
export const RUNNER_SETUP_REF = "runner-setup"

// ---- For views: words and choices every platform shows the same way ------------------------------------

/** A `bot-request` notice's state, read from the body the server keeps current ("Asked … to use @bot" while open). */
export type RequestNoticeState = "open" | "allowed" | "declined" | "expired"
export const requestNoticeState = (body: string): RequestNoticeState =>
  body === "Allowed" ? "allowed" : body === "Declined" ? "declined" : body === "Request expired" ? "expired" : "open"

/** Someone else's Bot whose owner lets it run on people's computers: "Run on my computer" may show. */
export const mayRunOnMyComputer = (bot: Bot, meId: string | undefined): boolean =>
  bot.runsOn !== "owner" && !sameId(bot.ownerId, meId)

/** A Bot Chat may be opened: mine, or one whose owner lets others (the server still checks my level). */
export const mayOpenBotChat = (bot: Bot, meId: string | undefined): boolean =>
  sameId(bot.ownerId, meId) || bot.chatAccess !== "owner"

/** How long an Activity turn took, in whole minutes (at least 1), or null while it runs. */
export const activityMinutes = (item: BotActivityItem): number | null =>
  item.endedAt === null ? null : Math.max(1, Math.round((item.endedAt - item.startedAt) / 60_000))

/** The order the level pickers list levels in. */
export const GRANT_LEVELS: ReadonlyArray<GrantLevel> = ["trusted", "user", "blocked"]

/** An Activity turn's state, as one of the words the list shows (the server's turn states are finer). */
export type ActivityState = "done" | "failed" | "stopped" | "waiting" | "running"
export const activityState = (state: string): ActivityState =>
  state === "done" || state === "completed"
    ? "done"
    : state === "failed" || state === "interrupted"
      ? "failed"
      : state === "stopped"
        ? "stopped"
        : state === "awaiting-approval"
          ? "waiting"
          : "running"

/** A T3 thread on the owner's own computer, in T3's local web app (its default port). */
export const t3ThreadUrl = (t3ThreadId: string) => `http://localhost:3773/${encodeURIComponent(t3ThreadId)}`
