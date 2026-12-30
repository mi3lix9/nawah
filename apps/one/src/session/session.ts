/**
 * The data bridge: the signed-in account's live store, exposed to React as a plain store.
 *
 * Screens use the hooks in `./provider.tsx`, not this file:
 *   const { store, connection } = useSessionState()   // re-renders on every change; derive in render
 *   const session = useSession()
 *   await session.call("conversations.send", {...})   // Promise; rejects with an Error whose message is
 *                                                     // `describeFailure` (show it with `toast(e.message)`) and
 *                                                     // whose `_tag` is the failure's ("NotFound", "Offline", …),
 *                                                     // with its `code` when the server gave one
 *   session.update((s) => markConversationRead(s, id, seq))  // local changes: loaded pages, optimistic sends
 *   session.setOpenConversation(id, atEnd) / (null)   // the conversation on screen: its live messages aren't unread
 *                                                     // while its newest message shows (`atEnd`)
 *
 * `store` is `@nawah/client`'s `Store`, kept current by `live` through `applyLive` exactly as the web does;
 * pure selectors (`homeRowTitle`, `presenceOf`, `unreadConversations`, …) are in `@nawah/client` too.
 * After every (re)connect the session reloads `bootstrap`, marks every conversation delivered (one
 * `markAllDelivered`) and preloads `preloadTargets`, 4 at a time (nothing marked read, failures silent);
 * live messages from others are acked in one call about every second.
 * Live changes are in `getState()` at once; subscribers hear of them at most once a frame.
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
  withReports,
  withStickers,
  mergeMarks,
  NawahClient,
  type NawahClientShape,
  preloadTargets,
  type Store,
  withLoaded,
  loadContacts,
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
import type { LiveEvent, Media, MediaId, MediaUpload, ServerInfo } from "@nawah/contracts"
import { Cause, Effect, Exit, Fiber, type ManagedRuntime, Option, Schedule, Stream } from "effect"
import { t } from "../i18n.ts"
import { oncePerFrame } from "./frames.ts"
import { PATIENCE, patient, within } from "./patience.ts"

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
  /** `atEnd`: its newest message is on screen, so the next one is seen as it comes. */
  readonly setOpenConversation: (conversationId: string | null, atEnd?: boolean) => void
  /** The Group whose Rooms or Room are on screen. */
  readonly setOpenGroup: (groupId: string | null) => void
  /** Nothing in the store is only from the last visit any more. */
  readonly confirmed: () => boolean
  /** Asks for the chat list again, after it failed. */
  readonly reload: () => void
  /** Settles once the server first said whether it has Bot summaries (or couldn't be asked). */
  readonly summariesKnown: Promise<void>
  /** Asking a Bot privately. What it holds is in `store.followUps`, so it ends with this session. */
  readonly followUps: FollowUpActions
  /** Disposed: what it still holds belongs to nobody. */
  readonly ended: () => boolean
  /** Hears each live event, with the store as it was before it. What is loaded is none. */
  readonly onLive: (listener: (event: LiveEvent, before: Store) => void) => () => void
  /** Stops live and the heartbeat. Idempotent. */
  readonly dispose: () => Promise<void>
}

const TYPING_MS = 4000
/** Messages a page: the conversation screen and the preload load the same page. */
export const PAGE = 50
type Mark = { readonly conversationId: string; readonly seq: number }

/** Everything in a store that a server answer brings as one thing. */
const partsOf = (s: Store): WeakSet<object> => {
  const parts = new WeakSet<object>()
  for (const g of Object.values(s.groups)) for (const x of [g, g.group, ...g.rooms]) parts.add(x)
  for (const c of Object.values(s.conversations)) for (const x of [c, c.conversation]) parts.add(x)
  for (const page of Object.values(s.messages)) for (const x of [page, ...page]) parts.add(x)
  for (const p of s.contacts) parts.add(p)
  return parts
}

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
  /** How long a read may stay without an answer, in ms. */
  readonly patience?: number
  /** The chat list of the last visit (`saved.ts`), shown until the server answers. */
  readonly seed?: Store
  /** What this device keeps (`storage.ts`). */
  readonly prefs: {
    readonly read: (key: string) => string | null
    readonly write: (key: string, value: string | null) => unknown
  }
}): Session => {
  const runtime = o.runtime
  const patience = o.patience ?? PATIENCE
  const listeners = new Set<() => void>()
  const hearers = new Set<(event: LiveEvent, before: Store) => void>()
  let state: SessionState = {
    store: { ...(o.seed ?? emptyStore), server: o.info },
    connection: "connecting",
    chats: o.seed ? "ready" : "loading",
  }
  /** What the last visit left and the server hasn't confirmed. Its parts, by identity: a live event changes one here and
   *  there, and what is around it is still from last time. */
  let unconfirmed: WeakSet<object> | null = o.seed ? partsOf(o.seed) : null
  let openGroupId: string | null = null
  let openConversationId: string | null = null
  let atEnd = false
  let disposed = false
  let disposing: Promise<void> | null = null
  const timers = new Set<ReturnType<typeof setTimeout>>()
  /** The timer that ends each person's typing. */
  const typing = new Map<string, ReturnType<typeof setTimeout>>()

  const tell = oncePerFrame(() => listeners.forEach((l) => l()))
  const set = (next: SessionState, when: "now" | "soon" = "now") => {
    if (disposed || next === state) return
    state = next
    tell[when]()
  }
  const updated = (f: (s: Store) => Store, when?: "soon") => {
    const store = f(state.store)
    if (store !== state.store) set({ ...state, store }, when)
  }
  const update = (f: (s: Store) => Store) => updated(f)
  /** For what arrives live: `getState` has it at once, the screen hears of it once a frame however much comes in. */
  const updateLive = (f: (s: Store) => Store) => updated(f, "soon")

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
        ? Object.assign(new Error(describeFailure(failure.value)), {
            _tag: failure.value._tag,
            ...("code" in failure.value && failure.value.code ? { code: failure.value.code } : {}),
          })
        : new Error(t("common.error"))
    })
  const call = <T extends ApiTag>(tag: T, payload: ApiPayload<T>) => run((c) => patient(c.call, patience)(tag, payload))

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
  const refreshReports = refresher({
    load: () => call("reports.status", {}),
    current: () => state.store.reports,
    apply: (reports) => update((s) => withReports(s, reports)),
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
  const follower = makeSummaryFollower({
    call,
    read,
    update: updateLive,
    preload,
    openConversation: () => openConversationId,
  })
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

  /** null when it is gone, or not for me; any other failure stays one. */
  const orGone = <A>(p: Promise<A>): Promise<A | null> =>
    p.catch((e: { _tag?: string }) => {
      if (e._tag === "NotFound" || e._tag === "Forbidden") return null
      throw e
    })

  /**
   * The first answer after a start with the last visit's chats: nothing of it stays that the server didn't confirm.
   * What is on screen is asked for before the rest goes, so it doesn't blink; if it is gone, it goes too.
   */
  const confirmed = async (from: WeakSet<object>): Promise<(s: Store) => Store> => {
    const [chat, groupId] = [openConversationId, openGroupId]
    const [view, page, group] = await Promise.all([
      chat === null ? null : orGone(call("conversations.get", { conversationId: chat as never })),
      chat === null
        ? null
        : orGone(call("messages.list", { conversationId: chat as never, beforeSeq: null, limit: PAGE })),
      groupId === null ? null : orGone(call("groups.get", { groupId: groupId as never })),
    ])
    const fresh = <A extends object>(all: Readonly<Record<string, A>>, parts: (a: A) => ReadonlyArray<object>) =>
      Object.fromEntries(Object.entries(all).filter(([, a]) => ![a, ...parts(a)].some((x) => from.has(x))))
    return (s) => {
      const clean: Store = {
        ...s,
        groups: { ...fresh(s.groups, (g) => [g.group, ...g.rooms]), ...(group ? { [group.group.id]: group } : {}) },
        conversations: fresh(s.conversations, (c) => [c.conversation]),
        messages: fresh(s.messages, (m) => m),
        contacts: s.contacts.filter((p) => !from.has(p)),
      }
      return chat !== null && view && page
        ? withLoaded({ ...clean, messages: { ...clean.messages, [chat]: [] } }, chat, view, page)
        : clean
    }
  }

  /** The chat list from the server. A failed load leaves the last one; the next reconnect tries again. */
  const load = async () => {
    const heard = stickerChanges
    if (state.chats === "failed") set({ ...state, chats: "loading" })
    try {
      const r = await run((c) => bootstrap(patient(c.call, patience)))
      const hadContacts = unconfirmed !== null && state.store.contacts.length > 0
      const clean = unconfirmed ? await confirmed(unconfirmed) : (s: Store) => s
      unconfirmed = null
      set({ ...state, store: applyBootstrap(clean(state.store), r), chats: "ready" })
      afterBootstrap()
      if (hadContacts)
        call("contacts.list", { query: "", offset: 0, limit: 100 }).then(
          (page) => update((s) => loadContacts(s, page, true)),
          () => {},
        )
      if (heard !== stickerChanges) refreshStickers()
    } catch {
      set({ ...state, chats: state.chats === "ready" ? "ready" : "failed" })
    }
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
        case "ReportsChanged":
          return refreshReports()
        case "Event": {
          const event = signal.event
          // A guest Bot's first reply: reload the conversation so its name and photo arrive.
          const guestIn = unknownBotAuthor(state.store, event)
          const before = state.store
          updateLive((s) =>
            applyLive(s, event, { openConversationId: o.visible() && atEnd ? openConversationId : null }),
          )
          hearers.forEach((hear) => hear(event, before))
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
            // Typing that ended with a message counts from the start again: the timer of before would end the next one.
            const key = `${where} ${event.memberId}`
            clearTimeout(typing.get(key))
            const t = setTimeout(() => {
              timers.delete(t)
              typing.delete(key)
              update((s) => expireTyping(s, where, event.memberId, token))
            }, TYPING_MS)
            typing.set(key, t)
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
    tell.stop()
    timers.forEach(clearTimeout)
    listeners.clear()
    hearers.clear()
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
    run: (action) => run((c) => action(patient(c.call, patience))),
    update,
    upload: (file, meta, onProgress) => {
      const tooBig = fileTooBig(state.store.server.rules, file.size)
      return tooBig ? Promise.reject(new Error(tooBig)) : run((c) => c.upload(file, meta, onProgress))
    },
    mediaUrl: (id) => run((c) => within(c.mediaUrl(id), patience)),
    setOpenConversation: (id, end = false) => {
      openConversationId = id
      atEnd = end
    },
    setOpenGroup: (id) => void (openGroupId = id),
    confirmed: () => unconfirmed === null,
    reload: () => void load(),
    summariesKnown,
    followUps,
    onLive: (hear) => (hearers.add(hear), () => void hearers.delete(hear)),
    ended: () => disposed,
    dispose,
  }
}
