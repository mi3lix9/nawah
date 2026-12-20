import { it } from "@effect/vitest"
import { Effect } from "effect"
import { SqlClient } from "effect/sql"
import { expect } from "vitest"
import { botWorld } from "../../test/bots.ts"
import { baseUrl, Server } from "../../test/httpServer.ts"
import { AutomationService, MAX_WEBHOOK_BODY } from "./AutomationService.ts"

const hit = (path: string, body: string) =>
  Effect.flatMap(baseUrl, (url) =>
    Effect.promise(() =>
      fetch(`${url}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body }),
    ).pipe(Effect.map((r) => r.status)),
  )

/** A body sent in chunks with no content-length: only reading it tells its size. */
const hitStreamed = (path: string, size: number) =>
  Effect.flatMap(baseUrl, (url) =>
    Effect.promise(() => {
      const chunk = new TextEncoder().encode("x".repeat(16 * 1024))
      let sent = 0
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (sent >= size) return controller.close()
          sent += chunk.byteLength
          controller.enqueue(chunk)
        },
      })
      return fetch(`${url}${path}`, { method: "POST", body, duplex: "half" } as RequestInit)
    }).pipe(Effect.map((r) => r.status)),
  )

it.layer(Server, { timeout: 120_000 })("POST /api/hooks/automations/:id/:secret", (it) => {
  it.effect("202 with the right secret, 404 with a wrong one, 429 inside 10 s, 413 past 64 KB", () =>
    Effect.gen(function* () {
      const automations = yield* AutomationService
      const sql = yield* SqlClient.SqlClient
      const { owner, bot } = yield* botWorld()
      const hook = yield* automations.save(owner.id, bot.id, null, {
        name: "Orders",
        enabled: true,
        when: { _tag: "webhook" },
        prompt: "A new order came in",
        target: { _tag: "bot-chat" },
        activeHours: null,
        timeZone: "UTC",
        thread: "fresh",
        skipIfNothingNew: false,
      })
      const path = new URL(hook.webhookUrl!).pathname
      expect(yield* hit(path.replace(/[^/]+$/, "wrong-secret"), "{}")).toBe(404)
      // The secret is checked before the body: a stranger's large body gets 404, not 413.
      expect(yield* hit(path.replace(/[^/]+$/, "wrong-secret"), "x".repeat(MAX_WEBHOOK_BODY + 1))).toBe(404)
      // A body without a length is read only up to the cap.
      expect(yield* hitStreamed(path, MAX_WEBHOOK_BODY * 4)).toBe(413)
      expect(yield* hit(`/api/hooks/automations/au_nope/${path.split("/").at(-1)}`, "{}")).toBe(404)
      expect(yield* hit(path, "x".repeat(MAX_WEBHOOK_BODY + 1))).toBe(413)
      expect(yield* hit(path, '{"order":7}')).toBe(202)
      expect(yield* hit(path, '{"order":8}')).toBe(429)
      const runs = yield* sql<{ payload: string }>`SELECT payload FROM automation_runs WHERE automation_id = ${hook.id}`
      expect(runs).toEqual([{ payload: '{"order":7}' }])
    }),
  )
})
