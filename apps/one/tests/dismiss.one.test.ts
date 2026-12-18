import { expect, test } from "one/test"
import { dismissTop, pushDismiss } from "../src/ui/dismiss.ts"

test("Back or Esc closes only the top overlay", () => {
  const log: Array<string> = []
  const off1 = pushDismiss(() => log.push("sheet"))
  const off2 = pushDismiss(() => log.push("viewer"))
  expect(dismissTop()).toBe(true)
  expect(log).toEqual(["viewer"])
  off2()
  expect(dismissTop()).toBe(true)
  expect(log).toEqual(["viewer", "sheet"])
  off1()
  expect(dismissTop()).toBe(false)
})

test("removing a lower overlay keeps the top one on top", () => {
  const log: Array<string> = []
  const off1 = pushDismiss(() => log.push("a"))
  const off2 = pushDismiss(() => log.push("b"))
  off1()
  dismissTop()
  expect(log).toEqual(["b"])
  off2()
})
