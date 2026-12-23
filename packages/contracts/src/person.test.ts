import { expect, it } from "vitest"
import { isReservedHandle } from "./person.ts"

it("reserved handles: Group mentions, and every name a summary folder can have", () => {
  for (const no of ["everyone", "@Room", "nawah_sum_", "nawah_sum_0a1b2c", "@Nawah_Sum_x"])
    expect(isReservedHandle(no)).toBe(true)
  for (const ok of ["ann", "everyone_1", "nawah", "nawah_summary", "my_nawah_sum_1"])
    expect(isReservedHandle(ok)).toBe(false)
})
