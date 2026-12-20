import { describe, expect, it } from "vitest"
import { slidingLimiter } from "./limiter.ts"

describe("slidingLimiter", () => {
  it("lets `limit` events through per window and frees them as the window slides", () => {
    const l = slidingLimiter(2, 1000)
    expect(l.hit("a", 0)).toBe(true)
    expect(l.hit("a", 10)).toBe(true)
    expect(l.hit("a", 20)).toBe(false)
    expect(l.hit("b", 20)).toBe(true)
    expect(l.fits("a", 999)).toBe(false)
    expect(l.hit("a", 1000)).toBe(true)
  })

  it("purges keys whose window emptied", () => {
    const l = slidingLimiter(5, 1000)
    for (let i = 0; i < 100; i++) l.hit(`ip${i}`, 0)
    expect(l.size).toBe(100)
    l.hit("late", 5000)
    expect(l.size).toBe(1)
  })
})
