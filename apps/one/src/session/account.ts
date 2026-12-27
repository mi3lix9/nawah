// Whose unsaved work (drafts, unsent messages, half-made settings) is in memory. The page outlives a sign-out, so the
// next person to sign in on it must not find any.
const forgets = new Set<() => void>()

/** `forget` drops what a module keeps in memory of the signed-in account, when that changes. */
export const onForgetAccount = (forget: () => void) => void forgets.add(forget)

const forgetAccount = () => forgets.forEach((f) => f())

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

/** `personId` signed in: they find their own drafts again after their session ended, never someone else's. */
export const enterAccount = (personId: string) => {
  if (lastPerson() !== personId) forgetPerson()
  device.write(PERSON, personId)
  if (account !== personId) forgetAccount()
  account = personId
}

/** Signed out, or moved to another server. */
export const leaveAccount = () => {
  account = null
  forgetPerson()
  forgetAccount()
}
