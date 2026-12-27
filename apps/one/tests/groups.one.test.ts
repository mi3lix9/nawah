import { expect, test } from "one/test"
import { editsOf } from "../src/features/group/edits.ts"
import { DAY, usable } from "../src/features/group/inviteRule.ts"
import { memberItems, pageItems } from "../src/features/group/memberList.ts"
import { memberPager, type PagerState } from "../src/features/group/memberPager.ts"
import { sightWords } from "../src/features/group/sightWords.ts"

const link = (code: string, o: object = {}) =>
  ({ code, createdBy: "p_me", expiresAt: 5 * DAY, maxUses: null, uses: 0, ...o }) as never

test("a link of mine that still works for a while is used again", () => {
  expect(usable([link("a")], "p_me", 0)?.code).toBe("a")
  expect(
    usable([link("a", { createdBy: "p_1" }), link("b", { maxUses: 1 }), link("c", { expiresAt: DAY / 2 })], "p_me", 0),
  ).toBe(undefined)
})

const person = (id: string, presence = "online") =>
  ({
    person: { id, displayName: id.slice(2), handle: id.slice(2), contact: null },
    status: { presence, dnd: false },
  }) as never
const member = (memberId: string, role = "member", roleIds: ReadonlyArray<string> = []) =>
  ({ memberId, role, roleIds }) as never
const store = { presence: {} } as never
const people = [person("p_zoe"), person("p_ann", "offline"), person("p_bob"), person("p_cat"), person("p_gone")]
const members = [member("p_zoe", "owner"), member("p_ann", "admin"), member("p_bob", "member", ["r1"]), member("p_cat")]
const said = (items: ReturnType<typeof memberItems>) =>
  items.map((x) => (x.kind === "head" ? `${x.title ?? x.role?.name} ${x.count}` : x.m.name))

test("the owner and admins come first wherever they are; who left is not there", () => {
  const roles = [{ id: "r1", name: "Designers", hoist: true, everyone: false, position: 1 }] as never
  expect(said(memberItems(store, { people, bots: [] }, members, roles))).toEqual([
    "owner 1",
    "zoe",
    "admins 1",
    "ann",
    "Designers 1",
    "bob",
    "online 1",
    "cat",
  ])
  expect(said(memberItems(store, { people, bots: [] }, members, roles, "@CA"))).toEqual(["online 1", "cat"])
})

test("a large Group keeps the server's order under one heading, with the count of all of them", () => {
  expect(said(pageItems(store, { people, bots: [] }, members, ["p_cat", "p_zoe"], 1248))).toEqual([
    "members 1248",
    "cat",
    "zoe",
  ])
  expect(pageItems(store, { people: [], bots: [] }, members, [], 0)).toEqual([])
})

const tick = () => new Promise<void>((r) => setTimeout(() => r(), 5))

test("two changes made close together both stay, and a refused one takes back only itself", async () => {
  let screen: ReadonlyArray<string> = []
  let server: ReadonlyArray<string> = []
  const seen: Array<string> = []
  const edits = editsOf<ReadonlyArray<string>>({
    get: () => screen,
    show: (s) => {
      screen = s
      seen.push(s.join(""))
    },
    send: async (next) => {
      await tick()
      if (next.includes("x")) throw new Error("no")
      return (server = next)
    },
    read: async () => server,
  })
  const [a, x, b] = [
    edits.change((s) => [...s, "a"]),
    edits.change((s) => [...s, "x"]),
    edits.change((s) => [...s, "b"]),
  ]
  // At once, before any answer.
  expect(screen.join("")).toBe("axb")
  expect((await a) === null && (await b) === null).toBe(true)
  expect((await x)?.message).toBe("no")
  expect(server.join("")).toBe("ab")
  expect(screen.join("")).toBe("ab")
  // The first answer never hid the later ones.
  expect(seen.includes("a")).toBe(true)
  expect(seen.slice(2, 4)).toEqual(["axb", "axb"])
})

test("rows read again never cover a change made meanwhile", async () => {
  let screen = "old"
  let answer = () => {}
  const edits = editsOf<string>({
    get: () => screen,
    show: (s) => void (screen = s),
    send: async (next) => next,
    read: () => new Promise((r) => (answer = () => r("stale"))),
  })
  const reading = edits.refresh()
  await edits.change(() => "mine")
  answer()
  await reading
  expect(screen).toBe("mine")
})

/** 250 members in parts of 100; an answer comes when `next` is called. */
const pagerOf = () => {
  let ids = Array.from({ length: 250 }, (_, i) => `p_${String(i).padStart(3, "0")}`)
  const waiting: Array<() => void> = []
  let shown: PagerState = { found: null, query: "", failed: false }
  const pager = memberPager({
    keep: () => {},
    say: (s) => void (shown = s),
    ask: (query, after) =>
      new Promise((done) =>
        waiting.push(() => {
          const found = ids.filter((id) => id.includes(query))
          const from = after === null ? 0 : found.findIndex((id) => id > after.memberId)
          const part = from < 0 ? [] : found.slice(from, from + 100)
          const last = part.at(-1)
          done({
            members: part.map((id) => member(id)),
            profiles: { people: part.map((id) => person(id)), bots: [] },
            total: found.length,
            next: last && last !== found.at(-1) ? { joinedAt: 0, memberId: last } : null,
          } as never)
        }),
      ),
  })
  const next = async () => {
    waiting.shift()?.()
    await tick()
  }
  return { pager, next, shown: () => shown, set: (f: (ids: Array<string>) => Array<string>) => void (ids = f(ids)) }
}

test("an answer for an older search, or an older list, is dropped", async () => {
  const { pager, next, shown } = pagerOf()
  void pager.search("")
  await next()
  void pager.more()
  void pager.search("p_24")
  await next()
  expect(shown().found?.order.length).toBe(100)
  await next()
  expect(shown().found?.query).toBe("p_24")
  expect(shown().found?.order.length).toBe(10)
})

test("someone leaving refreshes all that was loaded, as one, with no gap and the new total", async () => {
  const { pager, next, shown, set } = pagerOf()
  void pager.search("")
  await next()
  void pager.more()
  await next()
  expect(shown().found?.order.length).toBe(200)
  set((ids) => ids.filter((id) => id !== "p_005"))
  void pager.refresh()
  await next()
  // Half of it is there: the old list stays until all of it is.
  expect(shown().found?.order.length).toBe(200)
  await next()
  const { order, total } = shown().found!
  expect([order.length, total, order.includes("p_005"), order[199]]).toEqual([200, 249, false, "p_200"])
  void pager.more()
  await next()
  expect(shown().found?.order.length).toBe(249)
})

test("reaching the end while it is refreshed loads on after it", async () => {
  const { pager, next, shown } = pagerOf()
  void pager.search("")
  await next()
  void pager.refresh()
  pager.more()
  await next()
  await next()
  expect(shown().found?.order.length).toBe(200)
})

const change = (o: object) =>
  ({
    gains: { all: false, roles: [], members: [] },
    loses: { all: false, roles: [], members: [] },
    keep: { roles: [], members: [] },
    me: null,
    ...o,
  }) as never
const names = { role: () => "Team", member: (id: string) => id }

test("Rooms with the same change are told together, and who loses one hears of the Inbox", () => {
  const all = change({ gains: { all: true, roles: [], members: [] } })
  const plain = (s: string) => s.replace(/[\u2068\u2069]/g, "")
  expect(
    plain(
      sightWords(
        [
          { room: "a", change: all },
          { room: "b", change: all },
        ],
        names,
      ),
    ),
  ).toBe("Everyone in the Group will see #a and #b, with everything written there so far.")
  const lost = plain(
    sightWords(
      [
        {
          room: "a",
          change: change({ loses: { all: false, roles: ["r"], members: ["1", "2", "3", "4", "5"] }, me: "loses" }),
        },
      ],
      names,
    ),
  )
  expect(lost.includes("Will no longer see #a: people with the role Team, 1, 2, and 3 more.")).toBe(true)
  expect(lost.includes("Inbox")).toBe(true)
  expect(lost.includes("You lose it as well")).toBe(true)
})

test("a capped list leaves nobody out and gives no numbers", () => {
  const items = memberItems(store, { people, bots: [] }, members, [], "", true)
  expect(said(items).includes("gone")).toBe(true)
  expect(items.every((x) => x.kind !== "head" || x.count === null)).toBe(true)
})
