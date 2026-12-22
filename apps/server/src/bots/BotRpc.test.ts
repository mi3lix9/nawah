import { it } from "@effect/vitest"
import type { TurnId } from "@nawah/contracts"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { as, botStatus, botWorld, makeConnector, turnStates, until, waitFor } from "../../test/bots.ts"
import { person, send, TestApp } from "../../test/support.ts"
import { AuthService } from "../auth/AuthService.ts"
import { ConnectorService, LINK_TTL_MS } from "../connectors/ConnectorService.ts"
import { ConnectorRegistry } from "../connectors/ConnectorRegistry.ts"
import { sha256 } from "../util.ts"
import { ApprovalService } from "./ApprovalService.ts"

const forbidden = <A, E extends { _tag: string }, R>(self: Effect.Effect<A, E, R>) =>
  Effect.flip(self).pipe(Effect.map((e) => e._tag))

it.layer(TestApp, { timeout: 120_000 })("connectors: link and claim", (it) => {
  it.effect("a code is used once, and the token is stored hashed", () =>
    Effect.gen(function* () {
      const connectors = yield* ConnectorService
      const sql = yield* SqlClient.SqlClient
      const ann = yield* person("ann")
      const link = yield* connectors.createLink(ann.id)
      expect(link.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/)
      expect(link.command).toBe(`bun packages/connector/src/bin.ts connect http://localhost:4410 ${link.code}`)
      expect(link.expiresAt).toBe(LINK_TTL_MS)

      // A typo'd-case code still works: codes are upper case, people retype them.
      const claimed = yield* connectors.claim(link.code.toLowerCase(), "laptop")
      const [row] = yield* sql<{ tokenHash: string; name: string; ownerId: string }>`
        SELECT token_hash, name, owner_id FROM connectors WHERE id = ${claimed.connectorId}`
      expect(row).toEqual({ tokenHash: sha256(claimed.token), name: "laptop", ownerId: ann.id })
      expect(row!.tokenHash).not.toBe(claimed.token)

      // Used: the same code fails, and creates nothing.
      expect(yield* forbidden(connectors.claim(link.code, "laptop"))).toBe("Unauthenticated")
      expect(yield* forbidden(connectors.claim("AAAA-AAAA-AAAA", "laptop"))).toBe("Unauthenticated")
      const owned = yield* sql<{ n: number }>`SELECT count(*)::int AS n FROM connectors WHERE owner_id = ${ann.id}`
      expect(owned[0]?.n).toBe(1)
    }),
  )

  it.effect("an expired code fails", () =>
    Effect.gen(function* () {
      const connectors = yield* ConnectorService
      const ann = yield* person("ann")
      const link = yield* connectors.createLink(ann.id)
      yield* TestClock.adjust(`${LINK_TTL_MS + 1} millis`)
      expect(yield* forbidden(connectors.claim(link.code, "late"))).toBe("Unauthenticated")
    }),
  )

  it.effect("two claims of one code: exactly one wins", () =>
    Effect.gen(function* () {
      const connectors = yield* ConnectorService
      const ann = yield* person("ann")
      const link = yield* connectors.createLink(ann.id)
      const results = yield* Effect.all(
        Array.from({ length: 5 }, () => Effect.exit(connectors.claim(link.code, "box"))),
        { concurrency: "unbounded" },
      )
      expect(results.filter((r) => r._tag === "Success")).toHaveLength(1)
    }),
  )

  it.effect("5 links per hour per person", () =>
    Effect.gen(function* () {
      const connectors = yield* ConnectorService
      const ann = yield* person("ann")
      const ben = yield* person("ben")
      for (let i = 0; i < 5; i++) yield* connectors.createLink(ann.id)
      const limited = yield* Effect.flip(connectors.createLink(ann.id))
      expect(limited).toMatchObject({ _tag: "RateLimited", retryAfterMs: 3_600_000 })
      // Someone else is not affected; the hour passes.
      yield* connectors.createLink(ben.id)
      yield* TestClock.adjust("1 hour")
      yield* connectors.createLink(ann.id)
    }),
  )
})

it.layer(TestApp, { timeout: 120_000 })("bots and approvals: who may not", (it) => {
  it.effect("a non-owner can't create a Bot on someone else's connector, list its projects or revoke it", () =>
    Effect.gen(function* () {
      const { owner, connectorId, fake } = yield* botWorld()
      const mallory = yield* person("mallory")
      const h = yield* as(mallory.id)
      expect(yield* forbidden(h["connectors.projects"]({ connectorId }))).toBe("Forbidden")
      expect(
        yield* forbidden(
          h["bots.create"]({
            connectorId,
            t3ProjectId: "proj-1" as never,
            handle: "evilbot",
            displayName: "Evil",
            replyIn: "mention",
            runtimeMode: "auto",
            model: null,
          }),
        ),
      ).toBe("Forbidden")
      expect(yield* forbidden(h["connectors.revoke"]({ connectorId }))).toBe("Forbidden")
      // Nothing happened: no ListProjects went to the owner's computer, the computer is still online and listed.
      expect(fake.commands.filter((c) => c._tag === "ListProjects")).toHaveLength(1) // the owner's own create
      expect((yield* (yield* as(owner.id))["connectors.list"]())[0]).toMatchObject({ id: connectorId, online: true })
      expect(yield* (yield* as(mallory.id))["connectors.list"]()).toEqual([])
      expect(yield* (yield* as(mallory.id))["bots.list"]()).toEqual([])
    }),
  )

  it.effect("a non-owner can't open a Bot's chat, change it, delete it, stop it or read its rules", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      const mallory = yield* person("mallory")
      const h = yield* as(mallory.id)
      expect(yield* forbidden(h["bots.openChat"]({ botId: bot.id }))).toBe("Forbidden")
      expect(
        yield* forbidden(
          h["bots.update"]({
            botId: bot.id,
            displayName: "Mine",
            replyIn: "mention-or-reply",
            runtimeMode: "auto",
            model: null,
          }),
        ),
      ).toBe("Forbidden")
      expect(yield* forbidden(h["bots.delete"]({ botId: bot.id }))).toBe("Forbidden")
      expect(yield* forbidden(h["bots.stop"]({ botId: bot.id, turnId: "t_x" as TurnId }))).toBe("Forbidden")
      expect(yield* forbidden(h["approvals.rules"]({ botId: bot.id }))).toBe("Forbidden")
      // The owner still has everything.
      const mine = yield* as(owner.id)
      expect((yield* mine["bots.list"]())[0]!.bot).toMatchObject({
        id: bot.id,
        displayName: "Pony",
        replyIn: "mention",
        runtimeMode: "auto",
        model: null,
      })
      expect((yield* mine["bots.openChat"]({ botId: bot.id })).id).toBe(chat.id)
      expect(fake.commands.some((c) => c._tag === "Stop")).toBe(false)
    }),
  )

  it.effect("a non-owner can't see or decide an approval, and the Bot stays blocked", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, fake } = yield* botWorld()
      const mallory = yield* person("mallory")
      const approvals = yield* ApprovalService
      yield* send(owner.id, chat.id, "go")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      yield* fake.emit(bot.id, (turnId) => ({
        _tag: "ApprovalRequested",
        turnId,
        requestId: "req-1" as never,
        tool: "command",
        summary: "ls",
        detail: null,
      }))
      const [approval] = yield* waitFor(approvals.pending(owner.id), (p) => p.length === 1)
      const h = yield* as(mallory.id)
      for (const decision of ["allow-once", "always-allow", "deny"] as const)
        expect(yield* forbidden(h["approvals.decide"]({ approvalId: approval!.id, decision }))).toBe("Forbidden")
      expect(yield* forbidden(h["approvals.get"]({ approvalId: approval!.id }))).toBe("Forbidden")
      expect(yield* h["approvals.pending"]()).toEqual([])
      expect(fake.commands.some((c) => c._tag === "Respond")).toBe(false)
      expect((yield* approvals.get(owner.id, approval!.id)).state).toBe("pending")
      expect(yield* botStatus(bot.id)).toEqual({ state: "needs-you", detail: null })
      // An approval that doesn't exist.
      expect(yield* forbidden(h["approvals.decide"]({ approvalId: "a_nope" as never, decision: "allow-once" }))).toBe(
        "NotFound",
      )
    }),
  )

  it.effect("a non-owner can't remove an Always-allow rule", () =>
    Effect.gen(function* () {
      const { owner, bot } = yield* botWorld()
      const mallory = yield* person("mallory")
      const approvals = yield* ApprovalService
      yield* approvals.addRule(bot.id, "command", "ls", "exact", owner.id)
      const [rule] = yield* approvals.rules(owner.id, bot.id)
      expect(yield* forbidden((yield* as(mallory.id))["approvals.removeRule"]({ ruleId: rule!.id }))).toBe("Forbidden")
      expect(yield* approvals.rules(owner.id, bot.id)).toHaveLength(1)
      yield* (yield* as(owner.id))["approvals.removeRule"]({ ruleId: rule!.id })
      expect(yield* approvals.rules(owner.id, bot.id)).toEqual([])
    }),
  )

  it.effect("a Bot's handle can't be a person's or another Bot's", () =>
    Effect.gen(function* () {
      const { owner, connectorId, bot } = yield* botWorld()
      const h = yield* as(owner.id)
      const create = (handle: string) =>
        h["bots.create"]({
          connectorId,
          t3ProjectId: "proj-1" as never,
          handle,
          displayName: "X",
          replyIn: "mention",
          runtimeMode: "auto",
          model: null,
        })
      expect(yield* forbidden(create(owner.handle))).toBe("Conflict")
      expect(yield* forbidden(create(bot.handle))).toBe("Conflict")
      // And two creates racing for one free handle: one wins.
      const results = yield* Effect.all([Effect.exit(create("racebot")), Effect.exit(create("racebot"))], {
        concurrency: "unbounded",
      })
      expect(results.filter((r) => r._tag === "Success")).toHaveLength(1)
      expect(yield* (yield* ConnectorRegistry).isOnline(connectorId)).toBe(true)
    }),
  )

  it.effect("a sign-up racing a Bot create for one handle: exactly one wins (12 rounds)", () =>
    Effect.gen(function* () {
      const { owner, connectorId } = yield* botWorld()
      const h = yield* as(owner.id)
      const auth = yield* AuthService
      for (let i = 0; i < 12; i++) {
        const handle = `cross${i}_${owner.handle}`.slice(0, 30)
        const results = yield* Effect.all(
          [
            Effect.exit(
              h["bots.create"]({
                connectorId,
                t3ProjectId: "proj-1" as never,
                handle,
                displayName: "X",
                replyIn: "mention",
                runtimeMode: "auto",
                model: null,
              }),
            ),
            Effect.exit(
              auth.signUp({ email: `${handle}@test.dev`, password: "correct horse", handle, displayName: "Y" }),
            ),
          ],
          { concurrency: "unbounded" },
        )
        expect(results.filter((r) => r._tag === "Success")).toHaveLength(1)
      }
    }),
  )

  it.effect("a project the computer doesn't have can't become a Bot", () =>
    Effect.gen(function* () {
      const { owner, connectorId } = yield* botWorld()
      const error = yield* Effect.flip(
        (yield* as(owner.id))["bots.create"]({
          connectorId,
          t3ProjectId: "proj-unknown" as never,
          handle: "ghostbot",
          displayName: "Ghost",
          replyIn: "mention",
          runtimeMode: "auto",
          model: null,
        }),
      )
      expect(error._tag).toBe("NotFound")
    }),
  )

  it.effect("an offline computer: projects fail with Invalid", () =>
    Effect.gen(function* () {
      const owner = yield* person("ann")
      const { connectorId } = yield* makeConnector(owner)
      const error = yield* Effect.flip((yield* as(owner.id))["connectors.projects"]({ connectorId }))
      expect(error).toMatchObject({ _tag: "Invalid", message: "Your computer is offline" })
    }),
  )
})

it.layer(TestApp, { timeout: 120_000 })("connectors: revoke and delete", (it) => {
  it.effect("revoking ends the session, turns the owner's Bots off and removes the computer from the list", () =>
    Effect.gen(function* () {
      const { owner, bot, connectorId, chat, fake } = yield* botWorld()
      const h = yield* as(owner.id)
      expect(yield* botStatus(bot.id)).toMatchObject({ state: "idle" })
      yield* h["connectors.revoke"]({ connectorId })
      expect(yield* (yield* ConnectorRegistry).isOnline(connectorId)).toBe(false)
      yield* waitFor(botStatus(bot.id), (s) => s.state === "off")
      expect(yield* h["connectors.list"]()).toEqual([])
      // Messages wait; nothing is sent to a revoked computer.
      yield* send(owner.id, chat.id, "anyone?")
      // `send` returns after the Bot queued the trigger, so the turn is waiting, not started.
      expect(yield* turnStates(bot.id)).toEqual(["queued"])
      expect(fake.starts()).toHaveLength(0)
      // A revoked computer can't back a new Bot.
      const error = yield* Effect.flip(
        h["bots.create"]({
          connectorId,
          t3ProjectId: "proj-1" as never,
          handle: "newbot",
          displayName: "N",
          replyIn: "mention",
          runtimeMode: "auto",
          model: null,
        }),
      )
      expect(error._tag).toBe("NotFound")
    }),
  )

  it.effect("deleting a Bot removes its chat, membership and account, and frees its handle", () =>
    Effect.gen(function* () {
      const { owner, bot, chat, connectorId } = yield* botWorld()
      const h = yield* as(owner.id)
      yield* send(owner.id, chat.id, "hi")
      yield* h["bots.delete"]({ botId: bot.id })
      expect(yield* h["bots.list"]()).toEqual([])
      const sql = yield* SqlClient.SqlClient
      expect(yield* sql`SELECT 1 FROM conversations WHERE id = ${chat.id}`).toEqual([])
      expect(yield* sql`SELECT 1 FROM participants WHERE member_id = ${bot.id}`).toEqual([])
      expect(yield* sql`SELECT 1 FROM accounts WHERE id = ${bot.id}`).toEqual([])
      const again = yield* h["bots.create"]({
        connectorId,
        t3ProjectId: "proj-1" as never,
        handle: bot.handle,
        displayName: "Again",
        replyIn: "mention",
        runtimeMode: "auto",
        model: null,
      })
      expect(again.handle).toBe(bot.handle)
    }),
  )

  it.effect("the registry refuses a revoked connector", () =>
    Effect.gen(function* () {
      const { owner, connectorId } = yield* botWorld()
      yield* (yield* as(owner.id))["connectors.revoke"]({ connectorId })
      const error = yield* Effect.flip((yield* ConnectorRegistry).register(connectorId))
      expect(error._tag).toBe("ConnectorRevoked")
      expect(yield* (yield* ConnectorRegistry).isOnline(connectorId)).toBe(false)
    }),
  )

  it.effect("createLink's limit holds under concurrency: 12 parallel calls, exactly 5 links", () =>
    Effect.gen(function* () {
      const connectors = yield* ConnectorService
      const ann = yield* person("ann")
      const results = yield* Effect.all(
        Array.from({ length: 12 }, () => Effect.exit(connectors.createLink(ann.id))),
        { concurrency: "unbounded" },
      )
      expect(results.filter((r) => r._tag === "Success")).toHaveLength(5)
      const sql = yield* SqlClient.SqlClient
      const [row] = yield* sql<{ n: number }>`SELECT count(*)::int AS n FROM connector_links WHERE owner_id = ${ann.id}`
      expect(row!.n).toBe(5)
    }),
  )

  it.effect("a claim that fails to insert gives the code back", () =>
    Effect.gen(function* () {
      const connectors = yield* ConnectorService
      const ann = yield* person("ann")
      const link = yield* connectors.createLink(ann.id)
      // NUL can't be stored in text: the insert fails after the code was marked used.
      expect((yield* Effect.exit(connectors.claim(link.code, "bad\u0000name")))._tag).toBe("Failure")
      const ok = yield* connectors.claim(link.code, "good")
      expect(ok.connectorId).toMatch(/^k_/)
    }),
  )
})

it.layer(TestApp, { timeout: 120_000 })("bots: permission mode and model", (it) => {
  it.effect("create stores runtimeMode and model, update changes them, and StartTurn carries them", () =>
    Effect.gen(function* () {
      const model = { instanceId: "claudeAgent", model: "claude-opus-5-5" }
      const { owner, bot, chat, fake } = yield* botWorld("mention", { runtimeMode: "approval-required", model })
      expect(bot).toMatchObject({ runtimeMode: "approval-required", model })
      yield* send(owner.id, chat.id, "go")
      yield* until(
        () => fake.starts().length,
        (n) => n === 1,
      )
      expect(fake.starts()[0]).toMatchObject({ runtimeMode: "approval-required", model })
      const h = yield* as(owner.id)
      const updated = yield* h["bots.update"]({
        botId: bot.id,
        displayName: "Pony",
        replyIn: "mention",
        runtimeMode: "full-access",
        model: null,
      })
      expect(updated).toMatchObject({ runtimeMode: "full-access", model: null })
      expect((yield* h["bots.list"]())[0]!.bot).toMatchObject({ runtimeMode: "full-access", model: null })
    }),
  )

  it.effect("connectors.models lists the machine's models for its owner only", () =>
    Effect.gen(function* () {
      const { owner, connectorId, fake } = yield* botWorld()
      const mallory = yield* person("mallory")
      const models = yield* (yield* as(owner.id))["connectors.models"]({ connectorId })
      expect(models).toMatchObject([{ label: "Claude Opus 5.5", selection: { model: "claude-opus-5-5" } }])
      expect(yield* forbidden((yield* as(mallory.id))["connectors.models"]({ connectorId }))).toBe("Forbidden")
      expect(fake.commands.filter((c) => c._tag === "ListModels")).toHaveLength(1)
    }),
  )
})
