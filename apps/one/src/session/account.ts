// Whose unsaved work (drafts, unsent messages, half-made settings) is in memory. The page outlives a sign-out, so the
// next person to sign in on it must not find any.
type Forget = (left: boolean) => void
const forgets = new Set<Forget>()
const leaves = new Set<Forget>()
const enters = new Set<(personId: string) => void>()

/** `forget` drops what a module keeps in memory of the signed-in account, when that changes. `left`: they signed out, so
 *  what is kept of them on this device goes too. */
export const onForgetAccount = (forget: Forget) => void forgets.add(forget)
/** `leave` runs before that, while what they left is still in memory: the moment to keep it, or to stop keeping it. */
export const onLeavingAccount = (leave: Forget) => void leaves.add(leave)
/** `enter` runs when somebody else than the last account signed in, after what that one left is gone. */
export const onEnterAccount = (enter: (personId: string) => void) => void enters.add(enter)

const forgetAccount = (left: boolean) => {
  leaves.forEach((f) => f(left))
  forgets.forEach((f) => f(left))
}

/** `forget` drops what the device keeps of a person: when they sign out, their session ends, or someone else comes. A
 *  start of the app is none of these. */
const persons = new Set<() => void>()
export const onForgetPerson = (forget: () => void) => void persons.add(forget)

const PERSON = "person"
interface Device {
  readonly read: (key: string) => string | null
  readonly write: (key: string, value: string | null) => unknown
}
let device: Device = { read: () => null, write: () => {} }
/** Where this device keeps things (`storage.ts`). */
export const keepOn = (to: Device) => void (device = to)
/** Whose things this device keeps. */
export const lastPerson = () => device.read(PERSON)

export const forgetPerson = () => {
  device.write(PERSON, null)
  persons.forEach((f) => f())
}

let account: string | null = null
/** Who is signed in, to tell whether something that took its time still belongs to them. */
export const currentAccount = () => account

/** `personId` signed in: they find their own drafts again after their session ended, never someone else's. */
export const enterAccount = (personId: string) => {
  if (lastPerson() !== personId) forgetPerson()
  device.write(PERSON, personId)
  if (account === personId) return
  forgetAccount(false)
  account = personId
  enters.forEach((f) => f(personId))
}

/** Signed out, or moved to another server. */
export const leaveAccount = () => {
  account = null
  forgetPerson()
  forgetAccount(true)
}

/** Another tab signed this account out: what it had in memory here goes too. */
export const accountLeftElsewhere = () => {
  account = null
  forgetAccount(false)
}
