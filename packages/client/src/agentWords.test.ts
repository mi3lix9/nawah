import { assert, describe, it } from "@effect/vitest"
import type { Automation, AutomationTrigger } from "@nawah/contracts"
import { automationChip, momentWords, nextAutomation, nextAutomationAt, triggerWords } from "./agentWords.ts"

const MIN = 60_000
const g = "g_1" as never

describe("triggerWords", () => {
  const cases: ReadonlyArray<readonly [AutomationTrigger, string]> = [
    [{ _tag: "weekly", days: [0, 1, 2, 3, 4], time: "09:00" }, "Weekdays 9:00"],
    [{ _tag: "weekly", days: [1, 2, 3, 4, 5], time: "09:30" }, "Weekdays 9:30"],
    [{ _tag: "weekly", days: [0, 1, 2, 3, 4, 5, 6], time: "08:00" }, "Daily 8:00"],
    [{ _tag: "weekly", days: [5, 1], time: "16:00" }, "Mon Fri 16:00"],
    [{ _tag: "interval", minutes: 30 }, "Every 30 min"],
    [{ _tag: "interval", minutes: 60 }, "Every hour"],
    [{ _tag: "interval", minutes: 180 }, "Every 3 h"],
    [{ _tag: "interval", minutes: 2880 }, "Every 2 days"],
    [{ _tag: "check-in", minutes: 30 }, "Check-in · Every 30 min"],
    [{ _tag: "event", event: "member-joined", groupId: g, roomId: null }, "When someone joins"],
    [{ _tag: "event", event: "tag-added", groupId: g, roomId: null, tag: "bug" }, "When #bug is added"],
    [{ _tag: "event", event: "no-reply", groupId: g, roomId: null, idleMinutes: 90 }, "No reply for 1 h 30 min"],
    [{ _tag: "webhook" }, "Webhook"],
    [{ _tag: "connection", connectionId: "cn_1" as never }, "New outside conversation"],
  ]
  for (const [when, words] of cases) it(words, () => assert.strictEqual(triggerWords(when), words))
})

describe("momentWords", () => {
  const now = new Date(2026, 11, 21, 10, 0).getTime()
  it("minutes ahead", () => assert.strictEqual(momentWords(now + 5 * MIN, now), "in 5 min"))
  it("later today", () => assert.strictEqual(momentWords(new Date(2026, 11, 21, 14, 0).getTime(), now), "today 14:00"))
  it("tomorrow", () => assert.strictEqual(momentWords(new Date(2026, 11, 22, 9, 0).getTime(), now), "tomorrow 9:00"))
  it("past is now", () => assert.strictEqual(momentWords(now - MIN, now), "now"))
})

describe("nextAutomationAt", () => {
  // Monday 2026-12-21 10:00 UTC.
  const now = Date.UTC(2026, 11, 21, 10, 0)
  it("weekly: later the same day when the time is ahead", () =>
    assert.strictEqual(
      nextAutomationAt({ _tag: "weekly", days: [1], time: "11:00" }, now, "UTC"),
      Date.UTC(2026, 11, 21, 11, 0),
    ))
  it("weekly: the next listed day when today's time passed", () =>
    assert.strictEqual(
      nextAutomationAt({ _tag: "weekly", days: [0, 1, 2, 3, 4], time: "09:00" }, now, "UTC"),
      Date.UTC(2026, 11, 22, 9, 0),
    ))
  it("weekly: in the automation's zone", () =>
    // 09:00 in Riyadh (UTC+3) is 06:00 UTC; Monday's has passed, so Tuesday's.
    assert.strictEqual(
      nextAutomationAt({ _tag: "weekly", days: [2], time: "09:00" }, now, "Asia/Riyadh"),
      Date.UTC(2026, 11, 22, 6, 0),
    ))
  it("interval: a step after the last run", () =>
    assert.strictEqual(nextAutomationAt({ _tag: "interval", minutes: 30 }, now, "UTC", now - 10 * MIN), now + 20 * MIN))
  it("check-in: catches up past missed steps", () =>
    assert.strictEqual(nextAutomationAt({ _tag: "check-in", minutes: 30 }, now, "UTC", now - 70 * MIN), now + 20 * MIN))
  it("once: only ahead", () => {
    assert.strictEqual(nextAutomationAt({ _tag: "once", at: (now + MIN) as never }, now, "UTC"), now + MIN)
    assert.strictEqual(nextAutomationAt({ _tag: "once", at: (now - MIN) as never }, now, "UTC"), null)
  })
  it("events have no time", () => assert.strictEqual(nextAutomationAt({ _tag: "webhook" }, now, "UTC"), null))
})

describe("chips", () => {
  it("by trigger kind", () => {
    assert.strictEqual(automationChip({ kind: "weekly" }), "Scheduled")
    assert.strictEqual(automationChip({ kind: "check-in" }), "Check-in")
    assert.strictEqual(automationChip({ kind: "once" }), "Follow-up")
    assert.strictEqual(automationChip({ kind: "webhook" }), "Automation")
  })
  it("next automation skips off ones and ones without a time", () => {
    const a = (id: string, nextAt: number | null, enabled = true) => ({ id, nextAt, enabled }) as unknown as Automation
    assert.strictEqual(nextAutomation([a("x", 5, false), a("y", null), a("z", 9), a("w", 7)])?.id, "w")
    assert.strictEqual(nextAutomation([]), null)
  })
})
