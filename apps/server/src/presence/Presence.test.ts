import { it } from "@effect/vitest"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { expect } from "vitest"
import { eventually, flush, listen, person, TestApp } from "../../test/support.ts"
import { PeopleService } from "../people/PeopleService.ts"
import { ConversationService } from "../conversations/ConversationService.ts"
import { derivePresence, ONLINE_WINDOW_MS, Presence } from "./Presence.ts"

const statusOf = (id: Parameters<PeopleService["Service"]["withStatus"]>[0][number]) =>
  Effect.gen(function* () {
    const people = yield* PeopleService
    return (yield* people.withStatus([id]))[0]!.status
  })

it("derivePresence: online, away when all idle, offline after 60 s", () => {
  const t = 1_000_000
  expect(derivePresence([], t)).toBe("offline")
  expect(derivePresence([{ seenAt: t - 1, idle: false }], t)).toBe("online")
  expect(derivePresence([{ seenAt: t - 1, idle: true }], t)).toBe("away")
  expect(
    derivePresence(
      [
        { seenAt: t - 1, idle: true },
        { seenAt: t - 2, idle: false },
      ],
      t,
    ),
  ).toBe("online")
  expect(derivePresence([{ seenAt: t - ONLINE_WINDOW_MS, idle: false }], t)).toBe("offline")
})

it.layer(TestApp, { timeout: 120_000 })("Presence", (it) => {
  it.effect("online on heartbeat, offline 60 s after the last one", () =>
    Effect.gen(function* () {
      const presence = yield* Presence.client
      const ann = yield* person("ann")
      expect((yield* statusOf(ann.id)).presence).toBe("offline")

      yield* presence(ann.id).Heartbeat({ clientId: "tab-1", idle: false })
      expect((yield* statusOf(ann.id)).presence).toBe("online")

      // Heartbeats every 25 s keep her online well past 60 s.
      for (let i = 0; i < 4; i++) {
        yield* TestClock.adjust("25 seconds")
        yield* presence(ann.id).Heartbeat({ clientId: "tab-1", idle: false })
      }
      expect((yield* statusOf(ann.id)).presence).toBe("online")

      // No heartbeat: still online at 59 s, offline after 60 s (the entity's sweeper notices by itself).
      yield* TestClock.adjust("55 seconds")
      expect((yield* statusOf(ann.id)).presence).toBe("online")
      yield* TestClock.adjust("10 seconds")
      expect((yield* eventually(statusOf(ann.id), (s) => s.presence === "offline")).presence).toBe("offline")
    }),
  )

  it.effect("away while every client is idle; online again when one is active", () =>
    Effect.gen(function* () {
      const presence = yield* Presence.client
      const ann = yield* person("ann")
      yield* presence(ann.id).Heartbeat({ clientId: "tab-1", idle: true })
      expect((yield* statusOf(ann.id)).presence).toBe("away")
      yield* presence(ann.id).Heartbeat({ clientId: "phone", idle: false })
      expect((yield* statusOf(ann.id)).presence).toBe("online")
      yield* presence(ann.id).Disconnect({ clientId: "phone" })
      expect((yield* statusOf(ann.id)).presence).toBe("away")
      yield* presence(ann.id).Disconnect({ clientId: "tab-1" })
      expect((yield* statusOf(ann.id)).presence).toBe("offline")
    }),
  )

  it.effect("do not disturb shows while online; custom status clears itself at `until`", () =>
    Effect.gen(function* () {
      const presence = yield* Presence.client
      const ann = yield* person("ann")
      yield* presence(ann.id).Heartbeat({ clientId: "tab-1", idle: false })
      const t = yield* Effect.clockWith((c) => c.currentTimeMillis)
      const set = yield* presence(ann.id).SetStatus({
        custom: { emoji: "🍕", text: "lunch", until: t + 60_000 },
        dnd: true,
      })
      expect(set).toMatchObject({ presence: "dnd", dnd: true, custom: { text: "lunch" } })
      expect((yield* statusOf(ann.id)).custom).toMatchObject({ emoji: "🍕" })

      yield* TestClock.adjust("59 seconds")
      expect((yield* statusOf(ann.id)).custom).not.toBeNull()
      yield* presence(ann.id).Heartbeat({ clientId: "tab-1", idle: false })
      yield* TestClock.adjust("2 seconds")
      // The `until` timer clears it in its own fiber, which writes to the database a moment later.
      const cleared = yield* eventually(statusOf(ann.id), (s) => s.custom === null)
      expect(cleared).toMatchObject({ custom: null, presence: "dnd", dnd: true })

      // The cleared status is stored, not just hidden.
      const sql = yield* SqlClient.SqlClient
      const [row] = yield* eventually(
        sql<{ custom: unknown }>`SELECT custom FROM person_status WHERE person_id = ${ann.id}`,
        (rows) => rows[0]?.custom === null,
      )
      expect(row!.custom).toBeNull()
    }),
  )

  it.effect("people who share a conversation hear about changes, once per real change", () =>
    Effect.gen(function* () {
      const presence = yield* Presence.client
      const conversations = yield* ConversationService
      const [ann, ben, eve] = yield* Effect.all([person("ann"), person("ben"), person("eve")])
      yield* conversations.openChat(ann.id, ben.id)
      const benSees = yield* listen(ben.id)
      const eveSees = yield* listen(eve.id)

      yield* presence(ann.id).Heartbeat({ clientId: "tab-1", idle: false })
      yield* presence(ann.id).Heartbeat({ clientId: "tab-1", idle: false }) // no change: no event
      yield* flush
      expect(benSees).toEqual([
        {
          _tag: "PresenceChanged",
          memberId: ann.id,
          presence: "online",
          dnd: false,
          dndUntil: null,
          custom: null,
          lastSeen: null,
        },
      ])
      expect(eveSees).toEqual([])

      yield* TestClock.adjust("70 seconds")
      yield* eventually(
        Effect.sync(() => benSees.length),
        (n) => n >= 2,
      )
      expect(benSees.map((e) => e._tag === "PresenceChanged" && e.presence)).toEqual(["online", "offline"])
    }),
  )
})
