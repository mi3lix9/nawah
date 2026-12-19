import { describe, expect, it } from "@effect/vitest"
import { type LiveSignal, NawahClient, type NawahClientShape, Offline } from "@nawah/client"
import type { HomeRow, LiveEvent, Message } from "@nawah/contracts"
import { Effect, Layer, Queue, Stream } from "effect"
import { makeSession, makeSwitcher } from "./session.ts"

/** A NawahClient whose live stream the test drives, and whose teardown it can see. */
const fakeClient = (home: ReadonlyArray<HomeRow> = [], failing = "connectors.list") => {
  const log: Array<string> = []
  let push: (s: LiveSignal) => void = () => {}
  const loads = { now: 0, max: 0 }
  const layer = Layer.effect(
    NawahClient,
    Effect.gen(function* () {
      const q = yield* Queue.unbounded<LiveSignal>()
      push = (s) => void Queue.offerUnsafe(q, s)
      log.push("built")
      yield* Effect.addFinalizer(() => Effect.sync(() => log.push("closed")))
      const call = ((tag: string) =>
        Effect.suspend(() => {
          log.push(tag)
          if (tag === failing) return Effect.fail(new Offline({ message: "Lost the connection." }))
          if (tag === "home.list") return Effect.succeed(home)
          if (tag === "me.get") return Effect.succeed(null)
          if (tag === "conversations.get")
            return Effect.promise(async () => {
              loads.max = Math.max(loads.max, ++loads.now)
              await new Promise((r) => setTimeout(r, 2))
              loads.now--
              return {
                conversation: { id: "c" },
                members: { people: [], bots: [], guests: [], former: [] },
                lastReadSeq: 0,
                receipts: [],
              } as never
            })
          return Effect.succeed([])
        })) as unknown as NawahClientShape["call"]
      return {
        mode: "fake",
        serverUrl: "",
        restore: Effect.succeed(null),
        signIn: () => Effect.die("unused"),
        signUp: () => Effect.die("unused"),
        signOut: Effect.sync(() => void log.push("signOut")),
        call,
        upload: () => Effect.die("unused"),
        mediaUrl: () => Effect.die("unused"),
        live: Stream.fromQueue(q),
      } satisfies NawahClientShape
    }),
  )
  return { layer, log, loads, push: (s: LiveSignal) => push(s), built: () => until(() => log.includes("built")) }
}

const until = async (check: () => boolean) => {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 5))
  expect(check()).toBe(true)
}

const message = (over: Partial<Message>): Message =>
  ({
    id: "m1",
    conversationId: "c1",
    seq: 2,
    authorId: "p_other",
    kind: "text",
    body: "hi",
    threadRootId: null,
    alsoSentToRoom: false,
    replyTo: null,
    mentions: [],
    reactions: [],
    replyCount: 0,
    deletedAt: null,
    editedAt: null,
    streaming: false,
    createdAt: 2,
    ...over,
  }) as Message

const chatRow = {
  type: "conversation",
  conversation: { id: "c1", kind: "chat", createdAt: 1 },
  lastMessage: null,
  unread: false,
  mentioned: false,
  members: { people: [], bots: [], guests: [], former: [] },
} as unknown as HomeRow

describe("session", () => {
  it("Connected goes online and loads; Disconnected goes offline", async () => {
    const f = fakeClient()
    const s = makeSession({ accountId: "a1", layer: f.layer, onEnded: () => {} })
    expect(s.getState().connection).toBe("connecting")
    let changes = 0
    s.subscribe(() => changes++)
    await f.built()
    f.push({ _tag: "Connected" })
    await until(() => s.getState().connection === "online" && f.log.includes("home.list"))
    f.push({ _tag: "Disconnected" })
    await until(() => s.getState().connection === "offline")
    expect(changes).toBeGreaterThanOrEqual(2)
    await s.dispose()
  })

  it("live events go through applyLive: a new message marks its chat unread, unless it is on screen", async () => {
    const f = fakeClient()
    const s = makeSession({ accountId: "a1", layer: f.layer, onEnded: () => {} })
    s.update((store) => ({ ...store, home: [chatRow] }))
    const event = (m: Message): LiveSignal => ({
      _tag: "Event",
      event: { _tag: "MessageUpserted", message: m } as LiveEvent,
    })
    s.setOpenConversation("c1")
    await f.built()
    f.push(event(message({ id: "m1" as Message["id"], seq: 2 })))
    await until(
      () =>
        s.getState().store.home[0]?.type === "conversation" &&
        (s.getState().store.home[0] as { lastMessage: Message | null }).lastMessage?.id === "m1",
    )
    expect(s.getState().store.home[0]).toMatchObject({ unread: false })
    s.setOpenConversation(null)
    f.push(event(message({ id: "m2" as Message["id"], seq: 3 })))
    await until(() => (s.getState().store.home[0] as { unread: boolean }).unread)
    await s.dispose()
  })

  it("after bootstrap: one markAllDelivered and at most 20 preloads, 4 at a time", async () => {
    const rows = Array.from(
      { length: 300 },
      (_, i) =>
        ({
          ...chatRow,
          conversation: { id: `c${i}`, kind: "chat", createdAt: 1 },
          lastMessage: message({ id: `m${i}` as Message["id"], conversationId: `c${i}` as never, createdAt: 1000 - i }),
          unread: true,
        }) as unknown as HomeRow,
    )
    const f = fakeClient(rows, "none")
    const s = makeSession({ accountId: "a1", layer: f.layer, onEnded: () => {} })
    await f.built()
    f.push({ _tag: "Connected" })
    await until(() => f.log.filter((t) => t === "messages.list").length === 20)
    await new Promise((r) => setTimeout(r, 20))
    expect(f.log.filter((t) => t === "conversations.get")).toHaveLength(20)
    expect(f.log.filter((t) => t === "conversations.markAllDelivered")).toHaveLength(1)
    expect(f.log).not.toContain("conversations.markDelivered")
    expect(f.loads.max).toBeLessThanOrEqual(4)
    await s.dispose()
  })

  it("call rejects with the describeFailure words", async () => {
    const f = fakeClient()
    const s = makeSession({ accountId: "a1", layer: f.layer, onEnded: () => {} })
    await expect(s.call("connectors.list", {} as never)).rejects.toThrow("Lost the connection.")
    await s.dispose()
  })

  it("Ended calls onEnded once", async () => {
    const f = fakeClient()
    const ended: Array<string> = []
    const sw = makeSwitcher({ layerFor: () => f.layer, onEnded: (id) => ended.push(id) })
    sw.use("a1")
    await f.built()
    f.push({ _tag: "Ended" })
    await until(() => ended.length === 1)
    expect(ended).toEqual(["a1"])
    await sw.current()?.dispose()
  })
})

describe("switcher", () => {
  it("switching account tears down the old runtime and builds the next", async () => {
    const a = fakeClient()
    const b = fakeClient()
    const sw = makeSwitcher({ layerFor: (id) => (id === "a" ? a.layer : b.layer), onEnded: () => {} })
    const first = sw.use("a")!
    expect(sw.use("a")).toBe(first) // same account: same session
    await first.call("bots.list", {})
    const second = sw.use("b")!
    expect(second).not.toBe(first)
    expect(second.accountId).toBe("b")
    await until(() => a.log.includes("closed")) // `use` tore the old one down by itself
    expect(b.log).not.toContain("closed")
    // the old session no longer changes state
    a.push({ _tag: "Connected" })
    expect(first.getState().connection).toBe("connecting")
    expect(sw.use(null)).toBeNull()
    await second.dispose()
    expect(b.log).toContain("closed")
  })
})
