// What a Bot's turn is read from: a long chat is read once for each change, not once for each row, and the screen hears
// of live changes once a frame.
import { emptyStore, type Store } from "@nawah/client"
import type { Message } from "@nawah/contracts"
import { expect, test } from "one/test"
import { makePress } from "../src/features/bot/turn/press.ts"
import { cardOf, isLatest, stepsOf, threadOfCard, waitingBeside } from "../src/features/bot/turn/steps.ts"
import { oncePerFrame } from "../src/session/frames.ts"

const chat = (n: number) => {
  const count = { reads: 0 }
  const list = Array.from({ length: n }, (_, i) => {
    const kind = i % 4 === 0 ? "bot-reply" : i % 4 === 3 ? "approval" : "bot-step"
    const turn = Math.floor(i / 4)
    const m = { id: `m_${i}`, conversationId: "c", threadRootId: null, authorId: "b", ref: `a_${i}`, body: "Expired" }
    return Object.defineProperty({ ...m, botTurnId: `t_${turn}`, deletedAt: null, streaming: false }, "kind", {
      get: () => (count.reads++, kind),
    }) as unknown as Message
  })
  return { list, count }
}

test("the steps, card and buttons of every row come from one read of the chat", () => {
  const { list, count } = chat(2000)
  const store = { ...emptyStore, messages: { c: list } } as unknown as Store
  for (const m of list.filter((_, i) => i % 4 === 0)) {
    expect(stepsOf(store, m).length).toBe(2)
    cardOf(store, m)
    isLatest(store, m)
  }
  // Only a card that waits asks this.
  expect(waitingBeside(store, list[3]!)).toEqual([])
  expect(isLatest(store, list[1999]!)).toBe(true)
  // Each row reading the chat again would be 500 times this.
  expect(count.reads < 12 * list.length).toBe(true)
})

test("the Thread of a waiting card is found, and Threads that didn't change aren't read again", () => {
  const { list, count } = chat(400)
  const threads = { r_1: list.slice(0, 200), r_2: list.slice(200) }
  const store = { ...emptyStore, threads } as unknown as Store
  expect(threadOfCard(store, "a_203")).toBe("r_2")
  const once = count.reads
  expect(threadOfCard({ ...store, threads: { ...threads, r_3: [] } } as unknown as Store, "a_203")).toBe("r_2")
  expect(count.reads - once < 400).toBe(true)
})

test("many live changes tell the screen once a frame; my own change tells it at once", () => {
  let told = 0
  let frame: (() => void) | null = null
  let dropped = 0
  const tell = oncePerFrame(
    () => void told++,
    (f) => {
      frame = f
      return () => void ((frame = null), dropped++)
    },
  )
  for (let i = 0; i < 20; i++) tell.soon()
  expect(told).toBe(0)
  frame!()
  expect(told).toBe(1)
  tell.soon()
  tell.now()
  expect(told).toBe(2)
  // The frame that waited has nothing left to say.
  expect([frame, dropped]).toEqual([null, 1])
  tell.soon()
  tell.stop()
  expect([told, dropped]).toEqual([2, 2])
})

test("while an Approval is pressed the cards stay as they are, until just after the press", () => {
  let later: (() => void) | null = null
  const press = makePress((f) => {
    later = f
    return () => void (later = null)
  })
  const heard: Array<boolean> = []
  press.subscribe(() => heard.push(press.held()))
  press.down()
  expect(press.held()).toBe(true)
  press.up()
  // The click comes after the finger is up: it must still land on the same button.
  expect(press.held()).toBe(true)
  later!()
  expect(heard).toEqual([true, false])
  // A second press right after the first keeps them.
  press.down()
  press.up()
  press.down()
  expect(press.held()).toBe(true)
})
