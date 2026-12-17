import { describe, expect, it } from "@effect/vitest"
import type { T3Model } from "@nawah/contracts"
import { DEFAULT_RUNTIME_MODE, noAutoNote, RUNTIME_MODES } from "./run.ts"

const model = (provider: string, runtimeModes: T3Model["runtimeModes"]): T3Model => ({
  selection: { instanceId: provider.toLowerCase(), model: "m" },
  label: "M",
  provider,
  runtimeModes,
})

describe("Bot run settings", () => {
  it("offers the four modes, Auto by default", () => {
    expect(RUNTIME_MODES).toEqual(["approval-required", "auto-accept-edits", "auto", "full-access"])
    expect(DEFAULT_RUNTIME_MODE).toBe("auto")
  })

  it("noAutoNote: only for Auto on a model whose provider lists modes without auto", () => {
    const codex = model("Codex", ["approval-required", "full-access"])
    expect(noAutoNote("auto", codex)).toBe("Codex has no Auto mode; this Bot runs with Full access.")
    expect(noAutoNote("full-access", codex)).toBeNull()
    expect(noAutoNote("auto", model("Claude", ["auto", "full-access"]))).toBeNull()
    expect(noAutoNote("auto", model("Any", []))).toBeNull()
    expect(noAutoNote("auto", undefined)).toBeNull()
  })
})
