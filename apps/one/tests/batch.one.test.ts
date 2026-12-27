import { expect, test } from "one/test"
import { OPEN_RULES } from "@nawah/contracts"
import { addTo, afterSend, NO_BATCH, without } from "../src/features/conversation/attach/batch.ts"
import type { Picked } from "../src/features/conversation/attach/picked.ts"

const pick = (key: string, size = 1): Picked => ({
  key,
  uri: key,
  name: `${key}.jpg`,
  type: "image/jpeg",
  size,
  kind: "image",
})
const many = (n: number) => Array.from({ length: n }, (_, i) => pick(`p${i}`))

test("ten go now and none is lost: the rest wait for the next message", () => {
  const b = addTo(NO_BATCH, many(14), OPEN_RULES)
  expect(b.files.length).toBe(10)
  expect(b.rest.map((f) => f.key)).toEqual(["p10", "p11", "p12", "p13"])
  expect(afterSend(b).files.map((f) => f.key)).toEqual(["p10", "p11", "p12", "p13"])
  expect(afterSend(afterSend(b)).files).toEqual([])
  expect(
    without(b, "p3")
      .files.map((f) => f.key)
      .includes("p10"),
  ).toBe(true)
})

test("a file over the server's limit is left out and named; the others stay", () => {
  const b = addTo(NO_BATCH, [pick("small"), pick("huge", 1e12)], OPEN_RULES)
  expect(b.files.map((f) => f.key)).toEqual(["small"])
  expect(b.tooBig.map((f) => f.key)).toEqual(["huge"])
})
