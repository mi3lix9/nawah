import { expect, test } from "one/test"
import { restoreAccount } from "../src/session/restore.ts"

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
const watch = (ask: () => Promise<string | null>) => {
  const seen: Array<string> = []
  const r = restoreAccount({
    ask,
    found: (p) => seen.push(`in ${p}`),
    none: () => seen.push("welcome"),
    unreachable: () => seen.push("unreachable"),
    patience: 20,
    pause: 30,
  })
  return { ...r, seen }
}

test("a start without the server never shows the welcome, and opens the app once it answers", async () => {
  let up = false
  const r = watch(() => (up ? Promise.resolve("ali") : Promise.reject(new Error("offline"))))
  await wait(5)
  expect(r.seen).toEqual(["unreachable"])
  up = true
  await wait(60)
  expect(r.seen.at(-1)).toBe("in ali")
  expect(r.seen.includes("welcome")).toBe(false)
})

test("a server that never answers says so, and Try again asks at once", async () => {
  let up = false
  const r = watch(() => (up ? Promise.resolve("ali") : new Promise(() => {})))
  await wait(25)
  expect(r.seen).toEqual(["unreachable"])
  up = true
  r.again()
  await wait(5)
  expect(r.seen).toEqual(["unreachable", "in ali"])
})

test("an answer that comes late still counts, and only a refused session is signed out", async () => {
  const late = watch(() => wait(28).then(() => "ali"))
  await wait(45)
  expect(late.seen).toEqual(["unreachable", "in ali"])
  const out = watch(() => Promise.resolve(null))
  await wait(5)
  expect(out.seen).toEqual(["welcome"])
})
