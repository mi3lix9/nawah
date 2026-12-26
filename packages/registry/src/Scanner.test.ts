import { describe, expect, it } from "@effect/vitest"
import { Duration, Effect } from "effect"
import { exampleFiles } from "@nawah/templates/testing"
import { openThread, read, Scanner } from "./Scanner.ts"

describe("Scanner", () => {
  it.live("answers from its thread what the same check answers here", () =>
    Effect.gen(function* () {
      const scan = yield* (yield* Scanner).open
      const files = exampleFiles({ firstTask: "a\u202eb" })
      const manifest = files[0] as { text: string }
      expect(yield* scan.parse(new TextEncoder().encode(manifest.text))).toMatchObject({ name: "Bug triager" })
      expect(yield* scan.parse(new TextEncoder().encode("{"))).toBeNull()
      expect(yield* scan.read(files)).toEqual(read(files))
    }).pipe(Effect.scoped, Effect.provide(Scanner.layer)),
  )

  it.live("stops a check that never ends, while everything else goes on", () =>
    Effect.gen(function* () {
      const ask = yield* openThread(Duration.millis(300))
      let ticks = 0
      const timer = setInterval(() => ticks++, 20)
      const started = performance.now()
      expect((yield* Effect.flip(ask({ hang: true }))).message).toBe("Checking it took too long.")
      expect(performance.now() - started).toBeLessThan(2000)
      // A blocked event loop gives 0 or 1; a busy machine gives fewer than the 15 there is time for.
      expect(ticks).toBeGreaterThan(1)
      clearInterval(timer)
      // The budget is for all of the repository's templates together.
      const again = performance.now()
      yield* Effect.flip(ask({ read: exampleFiles() }))
      expect(performance.now() - again).toBeLessThan(200)
    }).pipe(Effect.scoped),
  )
})
