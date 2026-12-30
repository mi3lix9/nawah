/**
 * What the app stores want of a server before their app may join it (specs/policies/SPEC.md §4). `GET /api/info` says
 * `safety` once all of it is on and the server has an owner, who answers the reports. Whoever builds one of these turns it on here.
 */
export const SAFETY = {
  /** People can report a message, a person, a Group… and the server's owner sees it. */
  reports: true,
  blocking: true,
  /** People can delete their own account, in the app and on the web. */
  accountDeletion: false,
}
export type Safety = typeof SAFETY

export const isSafe = (safety: Readonly<Record<keyof Safety, boolean>>) => Object.values(safety).every(Boolean)
