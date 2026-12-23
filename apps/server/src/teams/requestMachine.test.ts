import { describe, expect, it } from "vitest"
import { type Event, type LastTurn, REASONS, type RequestState, transition } from "./requestMachine.ts"

const turn = (state: LastTurn["state"], over: Partial<LastTurn> = {}): LastTurn => ({
  state,
  messageId: "m_1",
  asked: false,
  ...over,
})
const worked = (last: LastTurn | null, going = false, reason?: keyof typeof REASONS): Event => ({
  _tag: "Worked",
  going,
  last,
  reason,
})

describe("a request between Bots", () => {
  // What happens to an open one: the state, and the message or the reason that goes with it.
  const table: ReadonlyArray<readonly [string, Event, string]> = [
    ["the asked Bot still works on it", worked(null, true), "open"],
    ["it said something, but more of it is going", worked(turn("completed"), true), "open"],
    ["a turn failed, but more of it is going", worked(turn("failed"), true), "open"],
    ["its last turn answered", worked(turn("completed")), "answered m_1"],
    ["its last turn said nothing", worked(turn("completed", { messageId: null })), "failed failed"],
    ["it only said that it asked, and nothing came of it", worked(turn("completed", { asked: true })), "failed failed"],
    ["its last turn failed", worked(turn("failed")), "failed failed"],
    ["its last turn was stopped", worked(turn("stopped")), "failed stopped"],
    ["its last turn was interrupted", worked(turn("interrupted")), "failed interrupted"],
    ["its last turn never ran, for a reason", worked(turn("stopped"), false, "unavailable"), "failed unavailable"],
    ["it never had a turn", worked(null), "failed unavailable"],
    ...(Object.keys(REASONS) as Array<keyof typeof REASONS>).map(
      (reason) => [`it can't: ${reason}`, { _tag: "Refused", reason }, `failed ${reason}`] as const,
    ),
    ["a person took over", { _tag: "TakenOver" }, "dropped"],
  ]
  for (const [name, event, want] of table)
    it(name, () => {
      const next = transition("open", event)
      const got = next === null ? "open" : [next.state, next.answer ?? next.reason].filter((x) => x).join(" ")
      expect(got).toBe(want)
      // Closing always tells whoever asked, unless a person took over.
      expect(next?.tell ?? false).toBe(want !== "open" && want !== "dropped")
    })

  it("closes once: nothing moves a closed one", () => {
    for (const state of ["answered", "failed", "dropped"] satisfies ReadonlyArray<RequestState>)
      for (const [, event] of table) expect(transition(state, event)).toBeNull()
  })

  it("no reason says what really went wrong", () => {
    for (const words of Object.values(REASONS)) expect(words).toMatch(/^[a-z' ]{10,60}$/)
  })
})
