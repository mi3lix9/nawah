import { describe, expect, it } from "vitest"
import { admit, minLevel, owedBy, type StepRow } from "./limits.ts"

const limits = { steps: 12, botsPerMessage: 3, pingPong: 3 }
const step = (position: number, botId: string, askedBy: string | null): StepRow => ({
  position,
  botId,
  askedBy,
  answers: null,
})

describe("team limits", () => {
  it("botsPerMessage wakes only the first N mentioned, and drops the rest without pausing", () => {
    const out = admit({
      author: "a",
      targets: ["b", "c", "d"],
      steps: [step(0, "a", null)],
      limits: { ...limits, botsPerMessage: 2 },
      maxSteps: 12,
      pairFloor: 0,
    })
    expect(out).toEqual({ admitted: ["b", "c"], held: [], hit: null })
  })

  it("steps never pass the run's maximum; the rest wait for Continue", () => {
    const out = admit({
      author: "a",
      targets: ["b", "c"],
      steps: [step(0, "a", null)],
      limits,
      maxSteps: 2,
      pairFloor: 0,
    })
    expect(out).toEqual({ admitted: ["b"], held: ["c"], hit: "steps" })
  })

  it("pingPong counts back-and-forths between one pair, either way", () => {
    const steps = [step(0, "a", null), step(1, "b", "a"), step(2, "a", "b")]
    // a → b, b → a is one back-and-forth; a third handoff between them is a second.
    expect(
      admit({ author: "a", targets: ["b"], steps, limits: { ...limits, pingPong: 1 }, maxSteps: 12, pairFloor: 0 }),
    ).toEqual({ admitted: [], held: ["b"], hit: "ping-pong" })
    expect(
      admit({ author: "a", targets: ["b"], steps, limits: { ...limits, pingPong: 2 }, maxSteps: 12, pairFloor: 0 })
        .admitted,
    ).toEqual(["b"])
    // Another pair is counted on its own.
    expect(
      admit({ author: "a", targets: ["c"], steps, limits: { ...limits, pingPong: 1 }, maxSteps: 12, pairFloor: 0 })
        .admitted,
    ).toEqual(["c"])
  })

  it("each request is owed one answer, to whoever asked, so answers end", () => {
    const turn = (s: StepRow) => ({ ...s, turnId: `t${s.position}` })
    const answer = (position: number, botId: string, askedBy: string, answers: number) =>
      turn({ position, botId, askedBy, answers })
    const steps = [turn(step(0, "a", null)), turn(step(1, "b", "a")), turn(step(2, "c", "b"))]
    expect(owedBy(steps, "c", "t2")?.position).toBe(2)
    steps.push(answer(3, "b", "c", 2))
    // B goes on with C's answer: what it finishes now is for A.
    expect(owedBy(steps, "b", "t3")?.position).toBe(1)
    steps.push(answer(4, "a", "b", 1))
    expect([owedBy(steps, "a", "t4"), owedBy(steps, "b", "t3"), owedBy(steps, "c", "t2")]).toEqual([null, null, null])
    // Asked twice, it answers twice.
    const twice = [turn(step(0, "a", null)), turn(step(1, "b", "a")), turn(step(2, "b", "a")), answer(3, "a", "b", 1)]
    expect(owedBy(twice, "b", "t2")?.position).toBe(2)
  })

  it("Continue counts ping-pong afresh from its floor", () => {
    const steps = [step(0, "a", null), step(1, "b", "a"), step(2, "a", "b")]
    const out = admit({
      author: "a",
      targets: ["b"],
      steps,
      limits: { ...limits, pingPong: 1 },
      maxSteps: 12,
      pairFloor: 3,
    })
    expect(out.admitted).toEqual(["b"])
  })

  it("minLevel keeps the lower level", () => {
    expect(minLevel("owner", "user")).toBe("user")
    expect(minLevel("trusted", "owner")).toBe("trusted")
    expect(minLevel("user", "trusted")).toBe("user")
  })
})
