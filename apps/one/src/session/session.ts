/**
 * The data bridge: the signed-in account's live store, exposed to React as a plain store.
 *
 * Screens use the hooks in `./provider.tsx`, not this file:
 *   const { store, connection } = useSessionState()   // re-renders on every change; derive in render
 *   const session = useSession()
 *   await session.call("conversations.send", {...})   // Promise; rejects with an Error whose message is
 *                                                     // `describeFailure` (show it with `toast(e.message)`) and
 *                                                     // whose `_tag` is the failure's ("NotFound", "Offline", …)
 *   session.update((s) => markConversationRead(s, id, seq))  // local changes: loaded pages, optimistic sends
 *   session.setOpenConversation(id) / (null)          // the conversation on screen: its live messages aren't unread
 *
 * `store` is `@nawah/client`'s `Store`, kept current by `live` through `applyLive` exactly as the web does;
 * pure selectors (`homeRowTitle`, `presenceOf`, `unreadConversations`, …) are in `@nawah/client` too.
 * After every (re)connect the session reloads `bootstrap`, marks every conversation delivered (one
 * `markAllDelivered`) and preloads `preloadTargets`, 4 at a time (nothing marked read, failures silent);
 * live messages from others are acked in one call about every second.
 * It sends a heartbeat every 25 s (SPEC §8.3).
 * `connection`: "connecting" until the socket opens, then "online" / "offline".
 * When the server refuses the session (`Ended`), `onEnded` runs once: the provider signs out.
 */
import {
  ackFor,
  type ApiPayload,
  type ApiSuccess,
  type ApiTag,
  type Call,
  applyBootstrap,
  applyLive,
  withRequests,
  unknownBotAuthor,
  bootstrap,
  chunks,
  type ClientFailure,
  describeFailure,
  emptyStore,
  expireTyping,
  groupOfConversation,
  typingWhere,
  type LiveSignal,
  refresher,
  withStickers,
  mergeMarks,
  NawahClient,
  type NawahClientShape,
  preloadTargets,
  type Store,
  withLoaded,
  applyGroupGet,
  setRoles,
  fileTooBig,
  pinsOutOfSync,
  withPins,
  eachFew,
  type FollowUpActions,
  makeFollowUps,
  makeSummaryFollower,
  summariesOn,
  withSummariesRule,
} from "@nawah/client"
import type { Media, MediaId, MediaUpload, ServerInfo } from "@nawah/contracts"
import { Cause, Effect, Exit, Fiber, type ManagedRuntime, Option, Schedule, Stream } from "effect"
import { t } from "../i18n.ts"

export type Connection = "connecting" | "online" | "offline"
export interface SessionState {
  readonly store: Store
  readonly connection: Connection
  /** The chat list: `ready` once it is here, from the server or from the last visit. */
  readonly chats: "loading" | "ready" | "failed"
}

export interface Session {
  readonly accountId: string
  readonly getState: () => SessionState
  readonly subscribe: (listener: () => void) => () => void
  readonly call: <T extends ApiTag>(tag: T, payload: ApiPayload<T>) => Promise<ApiSuccess<T>>
  /** Runs one of `@nawah/client`'s actions (`loadTemplates`, `createBot`, …); rejects like `call`. */
  readonly run: <A>(action: (call: Call) => Effect.Effect<A, ClientFailure>) => Promise<A>
  readonly update: (f: (store: Store) => Store) => void
  /** `NawahClient.upload` as a Promise; rejects like `call`. */
  readonly upload: (file: Blob, meta: MediaUpload, onProgress?: (fraction: number) => void) => Promise<Media>
  /** `NawahClient.mediaUrl` as a Promise: resolve once per mounted viewer. */
  readonly mediaUrl: (id: MediaId) => Promise<string>
  readonly setOpenConversation: (conversationId: string | null) => void
  /** Asks for the chat list again, after it failed. */
  readonly reload: () => void
  /** Settles once the server first said whether it has Bot summaries (or couldn't be asked). */
  readonly summariesKnown: Promise<void>
  /** Asking a Bot privately. What it holds is in `store.followUps`, so it ends with this session. */
  readonly followUps: FollowUpActions
  /** Disposed: what it still holds belongs to nobody. */
  readonly ended: () => boolean
  /** Stops live and the heartbeat. Idempotent. */
  readonly dispose: () => Promise<void>
}

const TYPING_MS = 4000
/** Messages a page: the conversation screen and the preload load the same page. */
export const PAGE = 50
type Mark = { readonly conversationId: string; readonly seq: number }

export const makeSession = (o: {
  readonly accountId: string
  /** Provides the `NawahClient` reference; owned by the provider (it outlives a session: sign-in runs on it). */
  readonly runtime: ManagedRuntime.ManagedRuntime<never, never>
  readonly onEnded: () => void
  /** The app is on screen. While it isn't, live messages count as unread in the open conversation too. */
  readonly visible: () => boolean
  /** The server's name and rules as last known; asked again on every connect, then `onInfo`. */
  readonly info: ServerInfo
  readonly onInfo: (info: ServerInfo) => void
  /** The chat list of the last visit (`saved.ts`), shown until the server answers. */
  readonly seed?: Store
  /** What this device keeps (`storage.ts`). */
  readonly prefs: {
    readonly read: (key: string) => string | null
    readonly write: (key: string, value: string | null) => void
  }
}): Session => {
  const runtime = o.runtime
  const listeners = new Set<() => void>()
  let state: SessionState = {
    store: { ...(o.seed ?? emptyStore), server: o.info },
    connection: "connecting",
    chats: o.seed ? "ready" : "loading",
  }
  /** Conversations whose messages are from the last visit: more may have come since, so they never join a new page. */
  let old = new Set(Object.keys(o.seed?.messages ?? {}))
  let openConversationId: string | null = null
  let disposed = false
  let disposing: Promise<void> | null = null
  const timers = new Set<ReturnType<typeof setTimeout>>()

  const set = (next: SessionState) => {
    if (disposed || next === state) return
    state = next
    listeners.forEach((l) => l())
  }
  const update = (f: (s: Store) => Store) => set({ ...state, store: f(state.store) })

  const withClient = <A, E>(f: (c: NawahClientShape) => Effect.Effect<A, E>) =>
    Effect.gen(function* () {
      return yield* f(yield* NawahClient)
    })

  // The client outlives a session: what is left of one that ended must never be sent as the next account.
  const run = <A>(f: (c: NawahClientShape) => Effect.Effect<A, ClientFailure>): Promise<A> =>
    disposed ? Promise.reject(Object.assign(new Error(t("fail.session")), { _tag: "Unauthenticated" })) : send(f)
  const send = <A>(f: (c: NawahClientShape) => Effect.Effect<A, ClientFailure>) =>
    runtime.runPromiseExit(withClient(f)).then((exit) => {
      if (Exit.isSuccess(exit)) return exit.value
      const failure = Cause.findErrorOption(exit.cause)
      throw Option.isSome(failure)
        ? Object.assign(new Error(describeFailure(failure.value)), { _tag: failure.value._tag })
        : new Error(t("common.error"))
    })
  const call = <T extends ApiTag>(tag: T, payload: ApiPayload<T>) => run((c) => c.call(tag, payload))

  const markDelivered = (marks: ReadonlyArray<Mark>) => {
    for (const part of chunks(mergeMarks(marks)))
      call("conversations.markDelivered", { marks: part as never }).catch(() => {})
  }

  /** A conversation's newest page in the store before it's opened; reads nothing. */
  /**
   * A Group I have loaded changed: roles and overwrites move `myPermissions` without any field of the event saying so,
   * so ask `groups.get` again (and `roles.list`, when its roles were loaded). Failures keep what the store has.
   */
  const refreshGroup = (groupId: string) => {
    call("groups.get", { groupId: groupId as never })
      .then((view) => update((s) => applyGroupGet(s, view)))
      .catch(() => {})
    if (state.store.roles[groupId])
      call("roles.list", { groupId: groupId as never })
        .then((roles) => update((s) => setRoles(s, groupId, roles)))
        .catch(() => {})
  }

  const preload = (conversationId: string) =>
    Promise.all([
      call("conversations.get", { conversationId: conversationId as never }),
      call("messages.list", { conversationId: conversationId as never, beforeSeq: null, limit: PAGE }),
    ]).then(([view, messages]) => update((s) => withLoaded(s, conversationId, view, messages)))

  /** A flow's pins again (after a message's pin changed, or a reconnect); only flows already loaded. Failures keep what's there. */
  const refreshPins = (conversationId: string, threadRootId: string | null) =>
    call("messages.pinned", { conversationId: conversationId as never, threadRootId: threadRootId as never }).then(
      (pins) => update((s) => withPins(s, conversationId, threadRootId, pins)),
      () => {},
    )

  const refreshStickers = refresher({
    load: () => call("stickers.library", {}),
    current: () => state.store.stickers,
    apply: (library) => update((s) => withStickers(s, library)),
  })
  /** `stickers.changes` heard so far: one during a bootstrap may be newer than the library it loaded. */
  let stickerChanges = 0

  /** Bootstrap doesn't carry Bot requests: the owner's open ones load after it and with each new one. */
  const loadRequests = () =>
    call("bots.requests", {}).then(
      (requests) => update((s) => withRequests(s, requests)),
      () => {},
    )

  // ---- Bot summaries: a stream of their own; `follower` (@nawah/client) does the rest.

  let sayKnown = () => {}
  const summariesKnown = new Promise<void>((done) => (sayKnown = done))
  const read = () => state.store
  const follower = makeSummaryFollower({ call, read, update, preload, openConversation: () => openConversationId })
  const followUps = makeFollowUps({
    call,
    read,
    update,
    firsts: {
      get: (key) => o.prefs.read(`summaries.first.${key}`),
      set: (key, id) => o.prefs.write(`summaries.first.${key}`, id),
    },
  })

  let summaries: Fiber.Fiber<void> | null = null
  /** Runs apart from the main stream's fiber. It ends by itself when the server turns summaries off. */
  const followSummaries = () => {
    if (disposed || summaries !== null || !summariesOn(state.store)) return
    const fiber = runtime.runFork(
      withClient((c) => c.summaries.pipe(Stream.runForEach((signal) => Effect.sync(() => follower.onSummary(signal))))),
    )
    summaries = fiber
    fiber.addObserver(() => {
      if (summaries === fiber) summaries = null
    })
  }

  /** Drops the pages of the last visit. The open one stays on screen until the new page takes its place. */
  const dropOld = () => {
    if (old.size === 0) return
    const open = openConversationId !== null && old.has(openConversationId) ? openConversationId : null
    const gone = old
    old = new Set()
    update((s) => ({
      ...s,
      messages: Object.fromEntries(Object.entries(s.messages).filter(([id]) => id === open || !gone.has(id))),
    }))
    if (open !== null)
      Promise.all([
        call("conversations.get", { conversationId: open as never }),
        call("messages.list", { conversationId: open as never, beforeSeq: null, limit: PAGE }),
      ]).then(
        ([view, page]) =>
          update((s) => withLoaded({ ...s, messages: { ...s.messages, [open]: [] } }, open, view, page)),
        () => {},
      )
  }

  /** The chat list from the server. A failed load leaves the last one; the next reconnect tries again. */
  const load = () => {
    const heard = stickerChanges
    if (state.chats === "failed") set({ ...state, chats: "loading" })
    return run((c) => bootstrap(c.call)).then(
      (r) => {
        dropOld()
        set({ ...state, store: applyBootstrap(state.store, r), chats: "ready" })
        afterBootstrap()
        if (heard !== stickerChanges) refreshStickers()
      },
      () => set({ ...state, chats: state.chats === "ready" ? "ready" : "failed" }),
    )
  }

  const afterBootstrap = () => {
    call("conversations.markAllDelivered", {}).catch(() => {})
    void loadRequests()
    for (const flow of Object.values(state.store.pins)) void refreshPins(flow.conversationId, flow.threadRootId)
    const ids = preloadTargets(state.store)
    void eachFew(ids, preload)
    follower.bootstrapped(ids)
  }

  let acks: Array<Mark> = []
  const ack = (mark: Mark) => {
    acks.push(mark)
    if (acks.length > 1) return
    const t = setTimeout(() => {
      timers.delete(t)
      markDelivered(acks)
      acks = []
    }, 1000)
    timers.add(t)
  }

  const onSignal = (signal: LiveSignal) =>
    Effect.gen(function* () {
      switch (signal._tag) {
        case "Connected": {
          set({ ...state, connection: "online" })
          follower.connected()
          const client = yield* NawahClient
          yield* Effect.forkChild(
            client.info.pipe(
              Effect.tap((info) =>
                Effect.sync(() => {
                  // Only this answer counts for summaries: `o.info` may be a guess, or from another day.
                  update((s) => withSummariesRule({ ...s, server: info }, info.rules.summaries))
                  followSummaries()
                  if (!disposed) o.onInfo(info)
                }),
              ),
              Effect.ignore,
              Effect.ensuring(Effect.sync(sayKnown)),
            ),
          )
          void load()
          return
        }
        case "Disconnected":
          return set({ ...state, connection: "offline", chats: state.chats === "loading" ? "failed" : state.chats })
        case "Ended":
          return o.onEnded()
        case "StickersChanged":
          stickerChanges += 1
          return refreshStickers()
        case "Event": {
          const event = signal.event
          // A guest Bot's first reply: reload the conversation so its name and photo arrive.
          const guestIn = unknownBotAuthor(state.store, event)
          update((s) => applyLive(s, event, { openConversationId: o.visible() ? openConversationId : null }))
          follower.onLive(event)
          if (event._tag === "GroupChanged" && state.store.groups[event.group.id]) refreshGroup(event.group.id)
          if (guestIn) void preload(guestIn).catch(() => {})
          // Someone joined or left the Group of the room on screen: its member list again. Other rooms load theirs when opened.
          if (
            event._tag === "MemberChanged" &&
            openConversationId !== null &&
            groupOfConversation(state.store, openConversationId)?.view.group.id === event.member.groupId
          )
            void preload(openConversationId).catch(() => {})
          if (event._tag === "InboxCreated" && event.item.kind === "bot-request") void loadRequests()
          // A message's shared pin changed (pinned, unpinned, deleted): the flow's pins are fetched again.
          if (event._tag === "MessageUpserted" && pinsOutOfSync(state.store, event.message))
            void refreshPins(event.message.conversationId, event.message.threadRootId)
          const mark = ackFor(event, state.store)
          if (mark) ack(mark)
          if (event._tag === "Typing") {
            const where = typingWhere(event)
            const token = state.store.typing[where]?.[event.memberId] ?? 0
            const t = setTimeout(() => {
              timers.delete(t)
              update((s) => expireTyping(s, where, event.memberId, token))
            }, TYPING_MS)
            timers.add(t)
          }
        }
      }
    })

  const clientId = `m_${o.accountId}_${Date.now().toString(36)}`.slice(0, 64)
  const heartbeat = Effect.gen(function* () {
    const client = yield* NawahClient
    if (state.connection === "online") yield* client.call("me.heartbeat", { clientId, idle: false }).pipe(Effect.ignore)
  }).pipe(Effect.repeat(Schedule.spaced("25 seconds")))

  const fiber = runtime.runFork(
    Effect.gen(function* () {
      const client = yield* NawahClient
      yield* Effect.forkChild(heartbeat)
      yield* client.live.pipe(Stream.runForEach(onSignal))
    }),
  )

  const dispose = () => {
    disposed = true
    timers.forEach(clearTimeout)
    listeners.clear()
    disposing ??= Effect.runPromise(
      Effect.all([Fiber.interrupt(fiber), summaries ? Fiber.interrupt(summaries) : Effect.void], { discard: true }),
    )
    return disposing
  }

  return {
    accountId: o.accountId,
    getState: () => state,
    subscribe: (l) => (listeners.add(l), () => void listeners.delete(l)),
    call,
    run: (action) => run((c) => action(c.call)),
    update,
    upload: (file, meta, onProgress) => {
      const tooBig = fileTooBig(state.store.server.rules, file.size)
      return tooBig ? Promise.reject(new Error(tooBig)) : run((c) => c.upload(file, meta, onProgress))
    },
    mediaUrl: (id) => run((c) => c.mediaUrl(id)),
    setOpenConversation: (id) => void (openConversationId = id),
    reload: () => void load(),
    summariesKnown,
    followUps,
    ended: () => disposed,
    dispose,
  }
}
