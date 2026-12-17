import { describe, expect, it } from "@effect/vitest"
import { PersonId } from "@nawah/contracts"
import { Effect, Fiber } from "effect"
import { TestClock } from "effect/testing"
import { defaultServerUrl, makeAccounts } from "./accounts.ts"

const DEFAULT = "https://nawah.app"

const setup = (o: { latency?: () => number; endSession?: Parameters<typeof makeAccounts>[0]["endSession"] } = {}) => {
  const list = new Map<string, string>()
  const secrets = new Map<string, string>()
  let n = 0
  // Real storage is async with uneven delays; `latency` makes each call wait that many ms.
  const wait = () => new Promise<void>((r) => (o.latency ? setTimeout(r, o.latency()) : r()))
  const accounts = makeAccounts({
    storage: {
      getItem: async (k) => (await wait(), list.get(k) ?? null),
      setItem: async (k, v) => (await wait(), void list.set(k, v)),
    },
    secrets: {
      getItemAsync: async (k) => (await wait(), secrets.get(k) ?? null),
      setItemAsync: async (k, v) => (await wait(), void secrets.set(k, v)),
      deleteItemAsync: async (k) => (await wait(), void secrets.delete(k)),
    },
    defaultServerUrl: DEFAULT,
    newId: () => `a${++n}`,
    ...(o.endSession ? { endSession: o.endSession } : {}),
  })
  return { accounts, list, secrets }
}

const person = (id: string, displayName = "Sara") => ({
  id: PersonId.make(id),
  handle: "sara",
  displayName,
  avatarColor: "#0f766e",
})
const signIn = (serverUrl: string, personId = "p_1", serverName: string | null = null, token = "t") => ({
  serverUrl,
  serverName,
  person: person(personId),
  token,
})

describe("accounts", () => {
  it("default server comes from EXPO_PUBLIC_NAWAH_URL", () => {
    expect(defaultServerUrl({ EXPO_PUBLIC_NAWAH_URL: "https://Chat.Example.com/" })).toBe("https://chat.example.com")
    expect(defaultServerUrl({})).toBe("http://localhost:4410")
  })

  it.effect("starts empty", () =>
    Effect.gen(function* () {
      expect(yield* setup().accounts.load).toEqual({ accounts: [], activeId: null })
    }),
  )

  it.effect("adds a default and a custom server account; labels differ", () =>
    Effect.gen(function* () {
      const { accounts } = setup()
      yield* accounts.add(signIn(DEFAULT))
      const s = yield* accounts.add(signIn("https://work.example.com/", "p_9", "Acme"))
      expect(s.accounts.map((a) => a.serverUrl)).toEqual([DEFAULT, "https://work.example.com"])
      expect(s.activeId).toBe("a2")
      expect(s.accounts.map(accounts.label)).toEqual(["Sara", "Sara · Acme"])
    }),
  )

  it.effect("custom server without a name is labelled by its host", () =>
    Effect.gen(function* () {
      const { accounts } = setup()
      const s = yield* accounts.add(signIn("http://10.0.2.2:4410"))
      expect(accounts.label(s.accounts[0]!)).toBe("Sara · 10.0.2.2:4410")
    }),
  )

  it.effect("same person on two servers is two accounts", () =>
    Effect.gen(function* () {
      const { accounts } = setup()
      yield* accounts.add(signIn(DEFAULT, "p_1"))
      const s = yield* accounts.add(signIn("https://other.example", "p_1"))
      expect(s.accounts).toHaveLength(2)
    }),
  )

  it.effect("re-adding the same server and person updates it instead of duplicating", () =>
    Effect.gen(function* () {
      const { accounts } = setup()
      yield* accounts.add(signIn(DEFAULT, "p_1", null, "old"))
      yield* accounts.add(signIn("https://other.example", "p_2"))
      const s = yield* accounts.add({
        ...signIn(`${DEFAULT}/`, "p_1", "Nawah", "new"),
        person: person("p_1", "Sara A"),
      })
      expect(s.accounts).toHaveLength(2)
      expect(s.accounts[0]).toMatchObject({ id: "a1", serverName: "Nawah", person: { displayName: "Sara A" } })
      expect(s.activeId).toBe("a1")
      expect(yield* accounts.token("a1")).toBe("new")
    }),
  )

  it.effect("switches; an unknown id changes nothing", () =>
    Effect.gen(function* () {
      const { accounts } = setup()
      yield* accounts.add(signIn(DEFAULT, "p_1"))
      yield* accounts.add(signIn(DEFAULT, "p_2"))
      expect((yield* accounts.switchTo("a1")).activeId).toBe("a1")
      expect((yield* accounts.switchTo("nope")).activeId).toBe("a1")
      expect((yield* accounts.load).activeId).toBe("a1")
    }),
  )

  it.effect("signing out of one account removes it and its token; the others stay", () =>
    Effect.gen(function* () {
      const { accounts, secrets } = setup()
      yield* accounts.add(signIn(DEFAULT, "p_1", null, "t1"))
      yield* accounts.add(signIn("https://other.example", "p_2", null, "t2"))
      const s = yield* accounts.signOut("a2")
      expect(s.accounts.map((a) => a.id)).toEqual(["a1"])
      expect(s.activeId).toBe("a1")
      expect(yield* accounts.token("a2")).toBeNull()
      expect(yield* accounts.token("a1")).toBe("t1")
      expect([...secrets.keys()]).toEqual(["nawah.token.a1"])
    }),
  )

  it.effect("signing out of a non-active account keeps the active one", () =>
    Effect.gen(function* () {
      const { accounts } = setup()
      yield* accounts.add(signIn(DEFAULT, "p_1"))
      yield* accounts.add(signIn(DEFAULT, "p_2"))
      expect(yield* accounts.signOut("a1")).toMatchObject({ activeId: "a2" })
      expect(yield* accounts.signOut("a2")).toEqual({ accounts: [], activeId: null })
    }),
  )

  it.effect("corrupt or wrongly shaped storage reads as no accounts", () =>
    Effect.gen(function* () {
      const { accounts, list } = setup()
      for (const raw of ["{not json", '{"accounts":[{"id":1}],"activeId":null}', "null"]) {
        list.set("nawah.accounts", raw)
        expect(yield* accounts.load).toEqual({ accounts: [], activeId: null })
      }
      // and it recovers on the next sign-in
      expect((yield* accounts.add(signIn(DEFAULT))).accounts).toHaveLength(1)
    }),
  )

  it.effect("tokens(id) reads and writes only that account's slot", () =>
    Effect.gen(function* () {
      const { accounts } = setup()
      yield* accounts.add(signIn(DEFAULT, "p_1", null, "t1"))
      yield* accounts.add(signIn(DEFAULT, "p_2", null, "t2"))
      const a1 = accounts.tokens("a1")
      expect(yield* a1.get).toBe("t1")
      yield* a1.set("t1b")
      expect(yield* accounts.token("a1")).toBe("t1b")
      yield* a1.set(null)
      expect(yield* accounts.token("a1")).toBeNull()
      expect(yield* accounts.token("a2")).toBe("t2")
    }),
  )

  it.live("parallel sign-outs never bring a removed account back", () =>
    Effect.gen(function* () {
      for (let round = 0; round < 20; round++) {
        const { accounts } = setup({ latency: () => Math.random() * 5 })
        yield* accounts.add(signIn(DEFAULT, "p_1"))
        yield* accounts.add(signIn("https://other.example", "p_2"))
        yield* accounts.add(signIn("https://third.example", "p_3"))
        yield* Effect.all([accounts.signOut("a1"), accounts.signOut("a2")], { concurrency: "unbounded" })
        expect((yield* accounts.load).accounts.map((a) => a.id)).toEqual(["a3"])
      }
    }),
  )

  it.effect("sign-out ends the server session with the account's token, then forgets it", () =>
    Effect.gen(function* () {
      const ended: Array<[string, string | null]> = []
      const { accounts } = setup({
        endSession: (a) => accounts.token(a.id).pipe(Effect.map((t) => void ended.push([a.serverUrl, t]))),
      })
      yield* accounts.add(signIn(DEFAULT, "p_1", null, "t1"))
      yield* accounts.add(signIn("https://other.example", "p_2", null, "t2"))
      // a1 is not the active account: Accounts → Sign out works on any of them
      yield* accounts.signOut("a1")
      expect(ended).toEqual([[DEFAULT, "t1"]])
      expect(yield* accounts.token("a1")).toBeNull()
    }),
  )

  it.effect("a failing or hanging server sign-out still removes the account", () =>
    Effect.gen(function* () {
      const failing = setup({ endSession: () => Effect.die("offline") }).accounts
      yield* failing.add(signIn(DEFAULT))
      expect((yield* failing.signOut("a1")).accounts).toEqual([])

      const hanging = setup({ endSession: () => Effect.never }).accounts
      yield* hanging.add(signIn(DEFAULT))
      const fiber = yield* Effect.forkChild(hanging.signOut("a1"))
      yield* TestClock.adjust("5 seconds")
      expect((yield* Fiber.join(fiber)).accounts).toEqual([])
    }),
  )
})
