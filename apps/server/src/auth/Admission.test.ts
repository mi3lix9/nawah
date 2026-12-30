import { it } from "@effect/vitest"
import { type GroupId, OPEN_RULES, type PersonId, type ServerRules, WORKSPACE_RULES } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { fakeOutside } from "../../test/connections.ts"
import { eventually, groupWith, listen, makeTestApp, person } from "../../test/support.ts"
import { OPEN_SETTINGS } from "../config/ownerSettings.ts"
import { BanService } from "../groups/BanService.ts"
import { GroupService } from "../groups/GroupService.ts"
import { PhotoStore } from "../groups/PhotoStore.ts"
import { asMember, sha256 } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"
import { Admission } from "./Admission.ts"
import { AuthService } from "./AuthService.ts"
import { EmailCodes } from "./EmailCodes.ts"

const SETUP = "let-me-in-now"
const NOT_IN = "You're not in this workspace. Ask an admin for an invite link."
const password = "correct horse"
const HOUR = 3_600_000

/** An app with these rules, and the emails it sent. */
const appWith = (rules: Partial<ServerRules>, base: ServerRules = OPEN_RULES) => {
  const outside = fakeOutside()
  const layer = makeTestApp(PhotoStore.layerMemory, {
    outsideHttp: outside.layer,
    resendApiKey: "re_test",
    owner: {
      ...OPEN_SETTINGS,
      rules: { ...base, email: true, ...rules },
      serverName: "Acme",
      setupCode: SETUP,
      emailFrom: "codes@acme.test",
      sessionDays: 7,
    },
  })
  /** Asks for a code and reads it from the email. Each test uses its own addresses. */
  const codeFor = (email: string, purpose: "sign-up" | "reset") =>
    Effect.gen(function* () {
      const before = outside.state.calls.length
      yield* (yield* EmailCodes).request(email, purpose, email)
      yield* eventually(
        Effect.sync(() => outside.state.calls.length),
        (n) => n > before,
      )
      const { to, text } = outside.state.calls.at(-1)!.json as { to: Array<string>; text: string }
      expect(to).toEqual([email])
      return /^\d{6}/.exec(text)![0]
    })
  return { layer, codeFor }
}

const wrong = (code: string) => (code === "000000" ? "000001" : "000000")

let n = 0
const newcomer = (email = `new${n++}@else.test`) => ({ email, password, displayName: "New Person" })

const signUp = (req: Parameters<(typeof Admission)["Service"]["signUp"]>[0]) =>
  Effect.flatMap(Effect.service(Admission), (a) => a.signUp(req))
const signIn = (req: Parameters<(typeof Admission)["Service"]["signIn"]>[0]) =>
  Effect.flatMap(Effect.service(Admission), (a) => a.signIn(req))

/** The refused sign-up's field; nothing of the account may be left. */
const refusedField = (req: Parameters<typeof signUp>[0]) =>
  Effect.gen(function* () {
    const e = yield* Effect.flip(signUp(req))
    const sql = yield* SqlClient.SqlClient
    expect(yield* sql`SELECT 1 FROM people WHERE email = ${req.email}`).toEqual([])
    return e._tag === "Refused" ? e.field : e._tag
  })

const isMember = (groupId: GroupId, id: PersonId) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    return (yield* sql`SELECT 1 FROM group_members WHERE group_id = ${groupId} AND member_id = ${id}`).length > 0
  })

const usesOf = (code: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    return (yield* sql<{ uses: number }>`SELECT uses FROM invites WHERE code = ${code}`)[0]!.uses
  })

/** Sets the workspace up once per app: its owner and Group. */
const setUp = Effect.gen(function* () {
  const w = yield* Workspace
  if (yield* w.needsSetup) yield* signUp({ ...newcomer("boss@acme.test"), setupCode: SETUP })
  return { owner: (yield* w.ownerId)!, home: (yield* w.homeGroupId)! }
})

const inviteTo = (owner: PersonId, groupId: GroupId, maxUses: number | null = null) =>
  Effect.gen(function* () {
    return (yield* (yield* GroupService).createInvite(owner, groupId, HOUR, maxUses)).code
  })

/** A Group from before the server became a workspace, written past `groups.create`. */
const hiddenGroup = (owner: PersonId) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient
    const code = `hidden${n++}`
    const id = `g_${code}`
    yield* sql`INSERT INTO groups (id, name, owner_id, created_at) VALUES (${id}, 'Old', ${owner}, 1)`
    yield* sql`INSERT INTO invites (code, group_id, created_by, expires_at) VALUES (${code}, ${id}, ${owner}, ${HOUR})`
    return code
  })

const open = appWith({})
it.layer(open.layer, { timeout: 120_000 })("an open server", (it) => {
  it.effect("anyone signs up; an invite joins its Group, counts its use and tells the Group", () =>
    Effect.gen(function* () {
      expect((yield* signUp(newcomer())).person.displayName).toBe("New Person")
      const { owner, group } = yield* groupWith(["ann"])
      const code = yield* inviteTo(owner.id, group.id, 1)
      const seen = yield* listen(owner.id)
      const joined = yield* signUp({ ...newcomer(), inviteCode: code })
      expect(yield* isMember(group.id, joined.person.id)).toBe(true)
      expect(yield* usesOf(code)).toBe(1)
      yield* eventually(
        Effect.sync(() => seen.map((e) => e._tag)),
        (tags) => tags.includes("MemberChanged") && tags.includes("MessageUpserted"),
      ).pipe(Effect.tap((tags) => Effect.sync(() => expect(tags).toContain("MemberChanged"))))
      expect(seen.map((e) => e._tag)).toContain("MessageUpserted")
    }),
  )

  it.effect("a taken handle rolls the membership and the invite's use back", () =>
    Effect.gen(function* () {
      const { owner, group } = yield* groupWith(["ann"])
      const code = yield* inviteTo(owner.id, group.id, 1)
      const taken = yield* Effect.flip(signUp({ ...newcomer(), handle: owner.handle, inviteCode: code }))
      expect(taken).toMatchObject({ _tag: "Taken", field: "handle" })
      expect(yield* usesOf(code)).toBe(0)
    }),
  )

  it.effect("a session lasts as long as the owner set", () =>
    Effect.gen(function* () {
      expect((yield* signUp(newcomer())).expiresAt).toBe(7 * 86_400_000)
    }),
  )

  it.effect("reset: signs every session out, takes the new password only, and its code works once", () =>
    Effect.gen(function* () {
      const auth = yield* AuthService
      const admission = yield* Admission
      const before = yield* signUp(newcomer("reset@else.test"))
      const socket = yield* Effect.forkChild(auth.sessionEnded(sha256(before.token)))
      const code = yield* open.codeFor("reset@else.test", "reset")
      const next = { email: "Reset@Else.test", code, password: "brand new pass" }
      expect(yield* Effect.flip(admission.resetPassword({ ...next, code: wrong(code) }))).toMatchObject({
        _tag: "Refused",
        field: "emailCode",
      })
      expect(yield* auth.authenticate(before.token)).toBe(before.person.id)

      const after = yield* admission.resetPassword(next)
      expect(yield* auth.authenticate(after.token)).toBe(before.person.id)
      expect((yield* Effect.flip(auth.authenticate(before.token)))._tag).toBe("Unauthenticated")
      yield* eventually(
        Effect.sync(() => socket.pollUnsafe()),
        (exit) => exit !== undefined,
      )
      expect(socket.pollUnsafe()).toBeDefined()
      expect((yield* Effect.flip(signIn({ email: next.email, password })))._tag).toBe("Unauthenticated")
      expect((yield* signIn({ email: next.email, password: next.password })).person.id).toBe(before.person.id)
      expect((yield* Effect.flip(admission.resetPassword(next)))._tag).toBe("Refused")
    }),
  )

  it.effect("of many racing resets with one code, exactly one wins", () =>
    Effect.gen(function* () {
      const admission = yield* Admission
      const email = "resetrace@else.test"
      yield* signUp(newcomer(email))
      const code = yield* open.codeFor(email, "reset")
      const results = yield* Effect.all(
        Array.from({ length: 4 }, (_, i) =>
          Effect.result(admission.resetPassword({ email, code, password: `brand new pass ${i}` })),
        ),
        { concurrency: "unbounded" },
      )
      expect(results.filter((r) => r._tag === "Success")).toHaveLength(1)
    }),
  )
})

const invited = appWith({ signUp: "invite" })
it.layer(invited.layer, { timeout: 120_000 })("NAWAH_SIGN_UP=invite", (it) => {
  it.effect("only a valid invite: none, made-up, expired and used-up ones are refused", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { owner, group } = yield* groupWith(["ann"])
      expect(yield* refusedField(newcomer())).toBe("inviteCode")
      expect(yield* refusedField({ ...newcomer(), inviteCode: "made-up" })).toBe("inviteCode")
      const once = yield* inviteTo(owner.id, group.id, 1)
      yield* signUp({ ...newcomer(), inviteCode: once })
      expect(yield* refusedField({ ...newcomer(), inviteCode: once })).toBe("inviteCode")
      const old = yield* inviteTo(owner.id, group.id)
      yield* sql`UPDATE invites SET expires_at = 0 WHERE code = ${old}`
      expect(yield* refusedField({ ...newcomer(), inviteCode: old })).toBe("inviteCode")
      // A setup code its owner chose lets one person in, who owns the server; after that it is worth nothing.
      yield* signUp({ ...newcomer(), setupCode: SETUP })
      expect(yield* refusedField({ ...newcomer(), setupCode: SETUP })).toBe("setupCode")
    }),
  )

  it.effect("sign-ups racing for an invite's last use: one account, one member", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const { owner, group } = yield* groupWith(["ann"])
      const inviteCode = yield* inviteTo(owner.id, group.id, 1)
      const emails = Array.from({ length: 5 }, (_, i) => `last${i}@else.test`)
      const results = yield* Effect.all(
        emails.map((e) => Effect.result(signUp({ ...newcomer(e), inviteCode }))),
        { concurrency: "unbounded" },
      )
      expect(results.filter((r) => r._tag === "Success")).toHaveLength(1)
      expect(yield* sql`SELECT 1 FROM people WHERE ${sql.in("email", emails)}`).toHaveLength(1)
      expect(yield* usesOf(inviteCode)).toBe(1)
    }),
  )
})

const domains = appWith({ signUp: "invite", emailDomains: ["acme.test"] })
it.layer(domains.layer, { timeout: 120_000 })("an allowed email domain", (it) => {
  it.effect("lets someone in with a right code; another domain, no code and a wrong code are refused", () =>
    Effect.gen(function* () {
      const email = "ann@acme.test"
      expect(yield* refusedField(newcomer())).toBe("email")
      expect(yield* refusedField(newcomer("x@sub.acme.test"))).toBe("email")
      expect(yield* refusedField(newcomer(email))).toBe("emailCode")
      const emailCode = yield* domains.codeFor(email, "sign-up")
      expect(yield* refusedField({ ...newcomer(email), emailCode: wrong(emailCode) })).toBe("emailCode")
      // Someone else's code proves nothing about this address.
      expect(yield* refusedField({ ...newcomer("bob@acme.test"), emailCode })).toBe("emailCode")
      expect((yield* signUp({ ...newcomer(email), emailCode })).person.displayName).toBe("New Person")
      // Used: only an email's owner is told that it has an account.
      expect(yield* Effect.flip(signUp({ ...newcomer(email), emailCode }))).toMatchObject({ field: "emailCode" })
    }),
  )

  it.effect("a sign-up code doesn't reset a password", () =>
    Effect.gen(function* () {
      const email = "cross@acme.test"
      yield* signUp({ ...newcomer(email), emailCode: yield* domains.codeFor(email, "sign-up") })
      const code = yield* domains.codeFor(email, "sign-up")
      const admission = yield* Admission
      expect(yield* Effect.flip(admission.resetPassword({ email, code, password }))).toMatchObject({
        field: "emailCode",
      })
    }),
  )

  it.effect("a handle taken after the code was right leaves the code usable", () =>
    Effect.gen(function* () {
      const email = "retry@acme.test"
      const { handle } = yield* person("held")
      const emailCode = yield* domains.codeFor(email, "sign-up")
      expect(yield* Effect.flip(signUp({ ...newcomer(email), handle, emailCode }))).toMatchObject({ field: "handle" })
      expect((yield* signUp({ ...newcomer(email), emailCode })).token).toBeTruthy()
    }),
  )

  it.effect("an invite still works for any address", () =>
    Effect.gen(function* () {
      const { owner, group } = yield* groupWith(["ann"])
      const { person } = yield* signUp({ ...newcomer(), inviteCode: yield* inviteTo(owner.id, group.id) })
      expect(yield* isMember(group.id, person.id)).toBe(true)
    }),
  )
})

it.layer(appWith({ emailDomains: ["acme.test"] }).layer, { timeout: 120_000 })("open, with domains", (it) => {
  it.effect("is open to those domains only, by code", () =>
    Effect.gen(function* () {
      expect(yield* refusedField(newcomer())).toBe("email")
      expect(yield* refusedField(newcomer("ann@acme.test"))).toBe("emailCode")
    }),
  )
})

const closed = appWith({ signUp: "closed", emailDomains: ["acme.test"], createBots: "admins" })
it.layer(closed.layer, { timeout: 120_000 })("NAWAH_SIGN_UP=closed, with an owner", (it) => {
  it.effect("refuses invites and allowed domains; only the setup code makes an account, once", () =>
    Effect.gen(function* () {
      const w = yield* Workspace
      const { owner, group } = yield* groupWith(["ann"])
      const inviteCode = yield* inviteTo(owner.id, group.id)
      expect(yield* refusedField({ ...newcomer(), inviteCode })).toBe("inviteCode")
      expect(yield* usesOf(inviteCode)).toBe(0)
      expect(yield* refusedField(newcomer("ann@acme.test"))).toBe("email")
      expect(yield* refusedField({ ...newcomer(), setupCode: "guess" })).toBe("setupCode")
      const boss = yield* signUp({ ...newcomer(), setupCode: SETUP })
      expect(yield* w.ownerId).toBe(boss.person.id)
      expect(yield* w.homeGroupId).toBeNull()
      expect(yield* refusedField({ ...newcomer(), setupCode: SETUP })).toBe("setupCode")
    }),
  )
})

it.layer(appWith({ createBots: "admins" }).layer, { timeout: 120_000 })("setup by sign-in", (it) => {
  it.effect("makes the first account the owner, once, and only with the right password", () =>
    Effect.gen(function* () {
      const w = yield* Workspace
      const [a, b] = [newcomer(), newcomer()]
      const ann = yield* signUp(a)
      yield* signUp(b)
      yield* Effect.flip(signIn({ email: a.email, password: "wrong horse!!", setupCode: SETUP }))
      yield* signIn({ email: a.email, password, setupCode: "guess" })
      expect(yield* w.needsSetup).toBe(true)
      yield* signIn({ email: a.email, password, setupCode: SETUP })
      expect(yield* w.ownerId).toBe(ann.person.id)
      yield* signIn({ email: b.email, password, setupCode: SETUP })
      expect(yield* w.ownerId).toBe(ann.person.id)
    }),
  )
})

it.layer(appWith({}, WORKSPACE_RULES).layer, { timeout: 120_000 })("setting a workspace up", (it) => {
  it.effect("nobody gets in before; of racing claims one wins and the rest leave nothing behind", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const auth = yield* AuthService
      const w = yield* Workspace
      const before = yield* person("early")
      const early = { email: `${before.handle}@test.dev`, password }
      expect(yield* Effect.flip(signIn(early))).toMatchObject({ _tag: "Refused", field: "setupCode" })
      expect(yield* refusedField(newcomer())).toBe("setupCode")
      expect(yield* refusedField({ ...newcomer(), setupCode: "guess" })).toBe("setupCode")

      const emails = Array.from({ length: 5 }, (_, i) => `claim${i}@acme.test`)
      const results = yield* Effect.all(
        emails.map((e) => Effect.result(signUp({ ...newcomer(e), setupCode: SETUP }))),
        { concurrency: "unbounded" },
      )
      const won = results.flatMap((r) => (r._tag === "Success" ? [r.success] : []))
      expect(won).toHaveLength(1)
      for (const r of results)
        if (r._tag === "Failure") expect(r.failure).toMatchObject({ _tag: "Refused", field: "setupCode" })
      expect(yield* sql`SELECT 1 FROM people WHERE ${sql.in("email", emails)}`).toHaveLength(1)
      expect(yield* sql`SELECT id, name, owner_id FROM groups`).toEqual([
        { id: yield* w.homeGroupId, name: "Acme", ownerId: won[0]!.person.id },
      ])
      expect(yield* w.ownerId).toBe(won[0]!.person.id)
      expect(yield* auth.authenticate(won[0]!.token)).toBe(won[0]!.person.id)

      const rooms = yield* sql<{ name: string; kind: string; joins: boolean }>`
        SELECT r.name, r.kind, r.id = g.join_room_id AS joins FROM rooms r JOIN groups g ON g.id = r.group_id
        ORDER BY r.position`
      expect(rooms).toEqual([
        { name: "announcements", kind: "announcements", joins: false },
        { name: "general", kind: "chat", joins: true },
      ])
    }),
  )
})

const work = appWith({ emailDomains: ["acme.test"] }, WORKSPACE_RULES)
it.layer(work.layer, { timeout: 120_000 })("a workspace", (it) => {
  it.effect("an invite or an allowed address joins its Group; an invite to a hidden Group is refused", () =>
    Effect.gen(function* () {
      const { owner, home } = yield* setUp
      const a = yield* signUp({ ...newcomer(), inviteCode: yield* inviteTo(owner, home) })
      expect(yield* isMember(home, a.person.id)).toBe(true)
      const email = "ann@acme.test"
      const b = yield* signUp({ ...newcomer(email), emailCode: yield* work.codeFor(email, "sign-up") })
      expect(yield* isMember(home, b.person.id)).toBe(true)

      const hidden = yield* hiddenGroup(owner)
      expect(yield* refusedField({ ...newcomer(), inviteCode: hidden })).toBe("inviteCode")
      expect(yield* usesOf(hidden)).toBe(0)
    }),
  )

  it.effect("an outsider: refused only after the right password, let in by an invite to its Group alone", () =>
    Effect.gen(function* () {
      const { owner, home } = yield* setUp
      const who = yield* person("outsider")
      const mine = { email: `${who.handle}@test.dev`, password }
      expect((yield* Effect.flip(signIn({ ...mine, password: "wrong horse!!" })))._tag).toBe("Unauthenticated")
      const refused = yield* Effect.flip(signIn(mine))
      expect(refused).toMatchObject({ _tag: "Refused", message: NOT_IN })
      const inviteCode = yield* hiddenGroup(owner)
      expect(yield* Effect.flip(signIn({ ...mine, inviteCode }))).toMatchObject({ message: NOT_IN })
      expect(yield* Effect.flip(signIn({ ...mine, inviteCode: "made-up" }))).toMatchObject({ message: NOT_IN })
      // The setup code is spent.
      expect(yield* Effect.flip(signIn({ ...mine, setupCode: SETUP }))).toMatchObject({ message: NOT_IN })

      const good = yield* inviteTo(owner, home)
      yield* signIn({ ...mine, inviteCode: good })
      expect(yield* isMember(home, who.id)).toBe(true)
      // A member's sign-in leaves the invite alone.
      yield* signIn({ ...mine, inviteCode: good })
      expect(yield* usesOf(good)).toBe(1)
    }),
  )

  it.effect("a removed person's token and ticket stop working; a banned one stays out with an invite", () =>
    Effect.gen(function* () {
      const auth = yield* AuthService
      const { owner, home } = yield* setUp
      const inviteCode = yield* inviteTo(owner, home)
      const req = newcomer()
      const { token, person: who } = yield* signUp({ ...req, inviteCode })
      const ticket = yield* auth.issueTicket(token)
      yield* (yield* GroupService).evict(home, who.id)
      expect((yield* Effect.flip(auth.redeemTicket(ticket)))._tag).toBe("Unauthenticated")
      expect((yield* Effect.flip(auth.authenticate(token)))._tag).toBe("Unauthenticated")
      expect((yield* Effect.flip(auth.issueTicket(token)))._tag).toBe("Unauthenticated")

      // The invite they came with, or any other they saw, no longer opens the door: only a new one does.
      const old = { email: req.email, password, inviteCode }
      expect(yield* Effect.flip(signIn(old))).toMatchObject({ field: "inviteCode", message: NOT_IN })
      expect(yield* refusedField({ ...newcomer(), inviteCode })).toBe("inviteCode")
      yield* signIn({ ...old, inviteCode: yield* inviteTo(owner, home) })
      yield* (yield* BanService).ban(owner, home, asMember(who.id), null)
      const fresh = yield* inviteTo(owner, home)
      expect(yield* Effect.flip(signIn({ ...old, inviteCode: fresh }))).toMatchObject({
        _tag: "Refused",
        message: "You're banned from this Group",
      })
      expect(yield* usesOf(fresh)).toBe(0)
      expect(yield* isMember(home, who.id)).toBe(false)
    }),
  )

  it.effect("someone removed doesn't come back as bob+2@ by an allowed domain; a member's alias is their own", () =>
    Effect.gen(function* () {
      const { home } = yield* setUp
      const joinBy = (email: string) =>
        Effect.flatMap(work.codeFor(email, "sign-up"), (emailCode) => signUp({ ...newcomer(email), emailCode }))
      const bob = yield* joinBy("bob@acme.test")
      expect(yield* isMember(home, (yield* joinBy("bob+work@acme.test")).person.id)).toBe(true)
      yield* (yield* GroupService).evict(home, bob.person.id)
      expect(yield* Effect.flip(joinBy("bob+2@acme.test"))).toMatchObject({ field: "email", message: NOT_IN })
      expect(yield* isMember(home, (yield* joinBy("bobby@acme.test")).person.id)).toBe(true)
    }),
  )

  it.effect("a reset gives someone outside no session, but keeps the new password for their next invite", () =>
    Effect.gen(function* () {
      const { owner, home } = yield* setUp
      const who = yield* person("forgot")
      const email = `${who.handle}@test.dev`
      const code = yield* work.codeFor(email, "reset")
      const next = "brand new pass"
      const refused = yield* Effect.flip((yield* Admission).resetPassword({ email, code, password: next }))
      expect(refused).toMatchObject({ _tag: "Refused", message: NOT_IN })
      const sql = yield* SqlClient.SqlClient
      expect(yield* sql`SELECT 1 FROM sessions WHERE person_id = ${who.id}`).toEqual([])
      const inviteCode = yield* inviteTo(owner, home)
      expect((yield* signIn({ email, password: next, inviteCode })).person.id).toBe(who.id)
    }),
  )
})

it.layer(appWith({ signUp: "open" }, WORKSPACE_RULES).layer, { timeout: 120_000 })("an open workspace", (it) => {
  it.effect("anyone signs up and is in its Group", () =>
    Effect.gen(function* () {
      const { home } = yield* setUp
      expect(yield* isMember(home, (yield* signUp(newcomer())).person.id)).toBe(true)
    }),
  )
})
