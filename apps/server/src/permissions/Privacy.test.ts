import { it } from "@effect/vitest"
import { PRIVACY_KEYS } from "@nawah/contracts"
import { Effect } from "effect"
import { expect } from "vitest"
import { Privacy } from "./Privacy.ts"

it.effect("today everyone sees everything and nobody is blocked", () =>
  Effect.gen(function* () {
    const privacy = yield* Privacy
    for (const key of PRIVACY_KEYS) expect(yield* privacy.canSee("p_viewer", "p_target", key)).toBe(true)
    expect(yield* privacy.isBlocked("p_a", "p_b")).toBe(false)
    expect(yield* privacy.isBlocked("p_b", "p_a")).toBe(false)
  }).pipe(Effect.provide(Privacy.layer)),
)
