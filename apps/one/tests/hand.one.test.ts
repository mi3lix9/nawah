import { expect, test } from "one/test"
import { makeHand } from "../src/ui/hand.ts"

const at = () => {
  const clock = { ms: 0 }
  return { clock, hand: makeHand(() => clock.ms) }
}

test("a list that has taken the finger moves by hand, through the fling, until it rests", () => {
  const { clock, hand } = at()
  hand.taken()
  for (clock.ms = 10; clock.ms < 2000; clock.ms += 16) expect(hand.moves()).toBe(true)
  clock.ms += 400
  expect(hand.moves()).toBe(false)
})

test("what the app moves isn't a hand: before any touch, and in the middle of a fling", () => {
  const { clock, hand } = at()
  expect(hand.moves()).toBe(false)
  hand.taken()
  clock.ms = 16
  expect(hand.moves()).toBe(true)
  hand.release()
  clock.ms = 32
  expect(hand.moves()).toBe(false)
})

test("a swipe on a message takes the finger too, but what moves the list later isn't it", () => {
  const { clock, hand } = at()
  hand.taken()
  clock.ms = 250
  expect(hand.moves()).toBe(false)
})
