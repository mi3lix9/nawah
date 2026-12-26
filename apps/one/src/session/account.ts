// Whose unsaved work (drafts, unsent messages, half-made settings) is in memory. The page outlives a sign-out, so the
// next person to sign in on it must not find any.
type Forget = (left: boolean) => void
const forgets = new Set<Forget>()
const enters = new Set<(personId: string) => void>()

/** `forget` drops what a module keeps in memory of the signed-in account, when that changes. `left`: they signed out, so
 *  what is kept of them on this device goes too. */
export const onForgetAccount = (forget: Forget) => void forgets.add(forget)
/** `enter` runs when somebody else than the last account signed in, after what that one left is gone. */
export const onEnterAccount = (enter: (personId: string) => void) => void enters.add(enter)

const forgetAccount = (left: boolean) => forgets.forEach((f) => f(left))

let account: string | null = null

/** `personId` signed in: they find their own drafts again after their session ended, never someone else's. */
export const enterAccount = (personId: string) => {
  if (account === personId) return
  forgetAccount(false)
  account = personId
  enters.forEach((f) => f(personId))
}

/** Signed out, or moved to another server. */
export const leaveAccount = () => {
  account = null
  forgetAccount(true)
}
