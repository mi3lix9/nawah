import { describe, expect, it } from "vitest"
import {
  backoffFactor,
  fold,
  inActiveHours,
  LATE_AFTER_MS,
  nextAt,
  nextOpen,
  reasonOf,
  skipReason,
} from "./schedule.ts"

const MIN = 60_000
const HOUR = 60 * MIN
const utc = (s: string) => Date.parse(`${s}Z`)

describe("nextAt", () => {
  it("weekly in a zone without DST: 09:00 Riyadh is 06:00 UTC, every day", () => {
    const daily = { _tag: "weekly" as const, days: [0, 1, 2, 3, 4, 5, 6], time: "09:00" }
    // 2026-12-20 is a Sunday. 05:00 UTC is 08:00 in Riyadh: today's 09:00 is still ahead.
    expect(nextAt(daily, utc("2026-12-20T05:00:00"), "Asia/Riyadh")).toBe(utc("2026-12-20T06:00:00"))
    // Exactly at the tick: the next one is tomorrow.
    expect(nextAt(daily, utc("2026-12-20T06:00:00"), "Asia/Riyadh")).toBe(utc("2026-12-21T06:00:00"))
  })

  it("weekdays skip the weekend, read in the automation's zone", () => {
    const weekdays = { _tag: "weekly" as const, days: [1, 2, 3, 4, 5], time: "09:00" }
    // Friday 2026-12-25 10:00 in Tokyo: next is Monday 2026-12-28 09:00 JST = 00:00 UTC.
    expect(nextAt(weekdays, utc("2026-12-25T01:00:00"), "Asia/Tokyo")).toBe(utc("2026-12-28T00:00:00"))
    // The same instant is still Thursday evening in Los Angeles: Friday 09:00 PST = 17:00 UTC.
    expect(nextAt(weekdays, utc("2026-12-25T01:00:00"), "America/Los_Angeles")).toBe(utc("2026-12-25T17:00:00"))
  })

  it("follows DST: 09:00 New York is 14:00 UTC in winter and 13:00 UTC in summer", () => {
    const daily = { _tag: "weekly" as const, days: [0, 1, 2, 3, 4, 5, 6], time: "09:00" }
    // DST starts 2027-03-14 at 02:00.
    expect(nextAt(daily, utc("2027-03-13T15:00:00"), "America/New_York")).toBe(utc("2027-03-14T13:00:00"))
    expect(nextAt(daily, utc("2027-03-12T15:00:00"), "America/New_York")).toBe(utc("2027-03-13T14:00:00"))
  })

  it("an unknown zone reads as UTC", () => {
    const daily = { _tag: "weekly" as const, days: [0, 1, 2, 3, 4, 5, 6], time: "09:00" }
    expect(nextAt(daily, utc("2026-12-20T05:00:00"), "Not/AZone")).toBe(utc("2026-12-20T09:00:00"))
  })

  it("interval, check-in with back-off, once, and triggers without a clock", () => {
    const t = utc("2026-12-20T00:00:00")
    expect(nextAt({ _tag: "interval", minutes: 30 }, t, "UTC")).toBe(t + 30 * MIN)
    expect(nextAt({ _tag: "check-in", minutes: 30 }, t, "UTC", 0)).toBe(t + 30 * MIN)
    expect(nextAt({ _tag: "check-in", minutes: 30 }, t, "UTC", 3)).toBe(t + 60 * MIN)
    expect(nextAt({ _tag: "check-in", minutes: 30 }, t, "UTC", 9)).toBe(t + 120 * MIN)
    expect(nextAt({ _tag: "once", at: t + HOUR }, t, "UTC")).toBe(t + HOUR)
    expect(nextAt({ _tag: "once", at: t }, t, "UTC")).toBeNull()
    expect(nextAt({ _tag: "webhook" }, t, "UTC")).toBeNull()
  })

  it("back-off doubles after three silent runs, up to 4×", () => {
    expect([0, 1, 2, 3, 4, 5, 10].map(backoffFactor)).toEqual([1, 1, 1, 2, 4, 4, 4])
  })
})

describe("active hours", () => {
  // Sunday to Thursday, 08:00–17:00 Riyadh (05:00–14:00 UTC).
  const work = { days: [0, 1, 2, 3, 4], start: "08:00", end: "17:00" }

  it("inside and outside, in the automation's zone", () => {
    expect(inActiveHours(null, 0, "UTC")).toBe(true)
    expect(inActiveHours(work, utc("2026-12-20T06:00:00"), "Asia/Riyadh")).toBe(true)
    expect(inActiveHours(work, utc("2026-12-20T15:00:00"), "Asia/Riyadh")).toBe(false)
    // Friday is off.
    expect(inActiveHours(work, utc("2026-12-25T06:00:00"), "Asia/Riyadh")).toBe(false)
  })

  it("nextOpen jumps to the window's next start", () => {
    // Thursday 2026-12-24 15:00 UTC (18:00 Riyadh): next open is Sunday 08:00 Riyadh.
    expect(nextOpen(work, utc("2026-12-24T15:00:00"), "Asia/Riyadh")).toBe(utc("2026-12-27T05:00:00"))
    const t = utc("2026-12-20T06:00:00")
    expect(nextOpen(work, t, "Asia/Riyadh")).toBe(t)
  })

  it("a run outside active hours is skipped", () => {
    const base = {
      paused: false,
      initiative: "schedules" as const,
      kind: "weekly" as const,
      createdBy: "owner" as const,
      activeHours: work,
      timeZone: "Asia/Riyadh",
      busy: false,
    }
    expect(skipReason({ ...base, now: utc("2026-12-20T06:00:00") })).toBeNull()
    expect(skipReason({ ...base, now: utc("2026-12-20T15:00:00") })).toBe("active-hours")
  })
})

describe("fold", () => {
  it("one due tick on time is one run, not late", () => {
    const t = utc("2026-12-20T00:00:00")
    const f = fold({ _tag: "interval", minutes: 15 }, t, t + 5_000, "UTC")
    expect(f).toEqual({ dueAt: t, ticks: 1, late: false, nextAt: t + 15 * MIN })
  })

  it("ticks missed while the server was down fold into one late run, and the next tick is after now", () => {
    const t = utc("2026-12-20T00:00:00")
    const now = t + 2 * HOUR + 5 * MIN
    const f = fold({ _tag: "interval", minutes: 15 }, t, now, "UTC")
    expect(f.ticks).toBe(9)
    expect(f.late).toBe(true)
    expect(f.nextAt).toBe(t + 2 * HOUR + 15 * MIN)
    expect(now - f.dueAt).toBeGreaterThan(LATE_AFTER_MS)
  })

  it("a missed weekly tick runs once and moves to next week", () => {
    const weekly = { _tag: "weekly" as const, days: [0], time: "09:00" }
    const due = utc("2026-12-20T09:00:00")
    const f = fold(weekly, due, due + 3 * HOUR, "UTC")
    expect(f).toMatchObject({ ticks: 1, late: true, nextAt: utc("2026-12-27T09:00:00") })
  })

  it("a once that fired has no next tick", () => {
    const at = utc("2026-12-20T09:00:00")
    expect(fold({ _tag: "once", at }, at, at + 1000, "UTC").nextAt).toBeNull()
  })
})

describe("skipReason", () => {
  const base = {
    paused: false,
    initiative: "full" as const,
    kind: "check-in" as const,
    createdBy: "owner" as const,
    activeHours: null,
    timeZone: "UTC",
    now: 0,
    busy: false,
  }
  it("paused, initiative and a previous run still going", () => {
    expect(skipReason(base)).toBeNull()
    expect(skipReason({ ...base, paused: true })).toBe("paused")
    expect(skipReason({ ...base, initiative: "off" })).toBe("initiative")
    // "schedules": only automations the owner made, and no check-ins.
    expect(skipReason({ ...base, initiative: "schedules" })).toBe("initiative")
    expect(skipReason({ ...base, initiative: "schedules", kind: "weekly", createdBy: "bot" })).toBe("initiative")
    expect(skipReason({ ...base, initiative: "schedules", kind: "weekly" })).toBeNull()
    expect(skipReason({ ...base, busy: true })).toBe("busy")
  })
})

it("reasons in words", () => {
  expect(reasonOf({ _tag: "weekly", days: [5, 1, 2, 3, 4], time: "09:00" })).toBe("Weekdays 09:00")
  expect(reasonOf({ _tag: "weekly", days: [0, 1, 2, 3, 4, 5, 6], time: "07:30" })).toBe("Every day 07:30")
  expect(reasonOf({ _tag: "interval", minutes: 30 })).toBe("Every 30 min")
})
