import { expect, it } from "vitest"
import { Schema } from "effect"
import { DELETED_HANDLE, isReservedHandle, Person } from "./person.ts"

it("reserved handles: Group mentions, and every name a summary folder can have", () => {
  for (const no of ["everyone", "@Room", DELETED_HANDLE, "nawah_sum_", "nawah_sum_0a1b2c", "@Nawah_Sum_x"])
    expect(isReservedHandle(no)).toBe(true)
  for (const ok of ["ann", "everyone_1", "nawah", "nawah_summary", "my_nawah_sum_1"])
    expect(isReservedHandle(ok)).toBe(false)
})

it("a person from a server that deletes no accounts is there", () => {
  const { deleted, contact } = Schema.decodeUnknownSync(Person)({
    id: "p_1",
    handle: "ann",
    displayName: "Ann",
    avatarColor: "#123456",
    photoUpdatedAt: null,
    createdAt: 1,
  })
  expect([deleted, contact]).toEqual([false, null])
})
