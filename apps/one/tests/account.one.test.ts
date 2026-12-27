import { expect, test } from "one/test"
import {
  enterAccount,
  forgetPerson,
  keepOn,
  leaveAccount,
  onForgetAccount,
  onForgetPerson,
} from "../src/session/account.ts"

test("signing out, or someone else signing in, forgets the last account; the same person keeps their drafts", () => {
  let forgot = 0
  onForgetAccount(() => forgot++)
  const forgets = (f: () => void) => {
    const before = forgot
    f()
    return forgot > before
  }
  enterAccount("ali")
  expect(forgets(() => enterAccount("ali"))).toBe(false) // their session ended, and they came back
  expect(forgets(() => enterAccount("sara"))).toBe(true)
  expect(forgets(leaveAccount)).toBe(true)
  expect(forgets(() => enterAccount("sara"))).toBe(true)
})

test("what a device keeps of a person survives a start, and goes with them: sign-out, an ended session, someone else", () => {
  const kept = new Map<string, string>()
  keepOn({ read: (k) => kept.get(k) ?? null, write: (k, v) => (v === null ? kept.delete(k) : kept.set(k, v)) })
  let forgot = 0
  onForgetPerson(() => forgot++)
  const forgets = (f: () => void) => {
    const before = forgot
    f()
    return forgot > before
  }
  // The app starts, and the last visit was theirs.
  leaveAccount()
  kept.set("person", "ali")
  expect(forgets(() => enterAccount("ali"))).toBe(false)
  expect(forgets(() => enterAccount("sara"))).toBe(true)
  expect(forgets(forgetPerson)).toBe(true) // their session ended
  expect(forgets(leaveAccount)).toBe(true)
  kept.set("person", "ali")
  expect(forgets(() => enterAccount("sara"))).toBe(true)
})
