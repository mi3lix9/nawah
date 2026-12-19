import { assert, describe, it } from "@effect/vitest"
import type { PersonWithStatus, PrivacyRule } from "@nawah/contracts"
import { setLocale } from "@nawah/ui/i18n"
import { FakeDb } from "./fake/db.ts"
import {
  blockedPartner,
  exceptionLists,
  knownPeople,
  lastSeenWords,
  pickerPeople,
  privacySummary,
  statusWords,
  withExceptions,
  withoutException,
} from "./privacy.ts"
import { homeRowTitle } from "./select.ts"
import { emptyStore, type Store } from "./store.ts"

const T0 = new Date(2026, 11, 19, 15, 0).getTime()
const MIN = 60_000

const storeOf = (db: FakeDb): Store => ({
  ...emptyStore,
  me: { person: db.people.get("p_ali")!, status: db.status.get("p_ali")! },
  home: db.homeRows(),
})

const rule = (r: Partial<PrivacyRule>): PrivacyRule => ({ base: "everybody", allow: [], deny: [], ...r })

describe("lastSeenWords", () => {
  it("says minutes, today, yesterday, a date, or the rounded time", () => {
    setLocale("en")
    assert.strictEqual(lastSeenWords({ at: T0 - 20_000 }, T0), "last seen just now")
    assert.strictEqual(lastSeenWords({ at: T0 - MIN }, T0), "last seen 1 minute ago")
    assert.strictEqual(lastSeenWords({ at: T0 - 5 * MIN }, T0), "last seen 5 minutes ago")
    assert.match(lastSeenWords({ at: T0 - 3 * 60 * MIN }, T0), /^last seen today at /)
    assert.match(lastSeenWords({ at: T0 - 24 * 60 * MIN }, T0), /^last seen yesterday at /)
    assert.match(lastSeenWords({ at: T0 - 5 * 24 * 60 * MIN }, T0), /^last seen Dec 14$/)
    assert.match(lastSeenWords({ at: new Date(2025, 2, 1).getTime() }, T0), /2025/)
    assert.strictEqual(lastSeenWords({ approx: "recently" }, T0), "last seen recently")
    assert.strictEqual(lastSeenWords({ approx: "long-ago" }, T0), "last seen a long time ago")
  })

  it("statusWords: presence while online, last seen when offline, Offline when unknown", () => {
    setLocale("en")
    const db = new FakeDb(() => T0)
    const store = storeOf(db)
    const mahdi = { person: db.people.get("p_mahdi")!, status: db.status.get("p_mahdi")! } as PersonWithStatus
    assert.strictEqual(statusWords(store, mahdi, T0), "Offline")
    const seen = { ...store, presence: { p_mahdi: { ...mahdi.status, lastSeen: { approx: "week" as const } } } }
    assert.strictEqual(statusWords(seen, mahdi, T0), "last seen within a week")
    const hussein = { person: db.people.get("p_hussein")!, status: db.status.get("p_hussein")! } as PersonWithStatus
    assert.strictEqual(statusWords(store, hussein, T0), "Online")
  })
})

describe("privacy rules", () => {
  it("summarises only the lists the base shows", () => {
    setLocale("en")
    assert.deepStrictEqual(exceptionLists("everybody"), { allow: false, deny: true })
    assert.deepStrictEqual(exceptionLists("nobody"), { allow: true, deny: false })
    assert.strictEqual(privacySummary(rule({})), "Everybody")
    assert.strictEqual(privacySummary(rule({ deny: ["p_a" as never], allow: ["p_b" as never] })), "Everybody (−1)")
    assert.strictEqual(privacySummary(rule({ base: "nobody", allow: ["p_b" as never] })), "Nobody (+1)")
    assert.strictEqual(
      privacySummary(rule({ base: "contacts", deny: ["p_a" as never], allow: ["p_b" as never, "p_c" as never] })),
      "My contacts (−1, +2)",
    )
  })

  it("adding to one list takes people out of the other; no duplicates", () => {
    const r = withExceptions(rule({ deny: ["p_a" as never] }), "allow", ["p_a", "p_b"])
    assert.deepStrictEqual(r, rule({ allow: ["p_a" as never, "p_b" as never], deny: [] }))
    assert.deepStrictEqual(withExceptions(r, "allow", ["p_b"]).allow, ["p_a", "p_b"] as ReadonlyArray<string>)
    assert.deepStrictEqual(withoutException(r, "allow", "p_a").allow, ["p_b"] as ReadonlyArray<string>)
  })
})

describe("people pickers", () => {
  it("knownPeople: contacts first by the name I give them, never me, narrowed by name or handle", () => {
    const db = new FakeDb(() => T0)
    const zed = db.addContact("p_omar", "Zed")
    const store = { ...storeOf(db), contacts: [zed] }
    const all = knownPeople(store)
    assert.strictEqual(all[0]!.person.id, "p_omar")
    assert.isFalse(all.some((p) => p.person.id === "p_ali"))
    assert.deepStrictEqual(
      knownPeople(store, "zed").map((p) => p.person.id),
      ["p_omar"],
    )
    assert.deepStrictEqual(
      knownPeople(store, "@hussein").map((p) => p.person.id),
      ["p_hussein"],
    )
    const extra = { ...zed, person: { ...zed.person, id: "p_new" as never, handle: "newbie", contact: null } }
    assert.strictEqual(pickerPeople(store, "", [extra, zed]).at(-1)!.person.id, "p_new")
    assert.strictEqual(pickerPeople(store, "", [extra, zed]).filter((p) => p.person.id === "p_omar").length, 1)
  })

  it("blockedPartner: only a Chat with one other person I blocked", () => {
    const db = new FakeDb(() => T0)
    const store = storeOf(db)
    const omar = { person: db.people.get("p_omar")!, status: db.status.get("p_omar")! } as PersonWithStatus
    const me = store.me!
    assert.isNull(blockedPartner(store, "chat", [me, omar]))
    const blocked = { ...store, blocked: [omar] }
    assert.strictEqual(blockedPartner(blocked, "chat", [me, omar])?.person.id, "p_omar")
    assert.isNull(blockedPartner(blocked, "room", [me, omar]))
  })

  it("a Chat's title is my name for them", () => {
    const db = new FakeDb(() => T0)
    db.addContact("p_hussein", "Boss")
    const row = db
      .homeRows()
      .find(
        (r) =>
          r.type === "conversation" && r.members.bots.length === 0 && r.members.people[0]?.person.id === "p_hussein",
      )
    if (row) assert.strictEqual(homeRowTitle(row), "Boss")
  })
})
