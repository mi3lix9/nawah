import { expect, test } from "one/test"
import { enterAccount, leaveAccount, onForgetAccount } from "../src/session/account.ts"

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
