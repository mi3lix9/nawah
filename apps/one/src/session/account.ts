// Whose unsaved work (drafts, unsent messages, half-made settings) is in memory. The page outlives a sign-out, so the
// next person to sign in on it must not find any.
const forgets = new Set<() => void>()

/** `forget` drops what a module keeps in memory of the signed-in account, when that changes. */
export const onForgetAccount = (forget: () => void) => void forgets.add(forget)

const forgetAccount = () => forgets.forEach((f) => f())

let account: string | null = null

/** `personId` signed in: they find their own drafts again after their session ended, never someone else's. */
export const enterAccount = (personId: string) => {
  if (account !== personId) forgetAccount()
  account = personId
}

/** Signed out, or moved to another server. */
export const leaveAccount = () => {
  account = null
  forgetAccount()
}
