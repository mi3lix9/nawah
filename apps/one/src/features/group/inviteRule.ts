// Which invite link is shown. Pure.
import type { Invite } from "@nawah/contracts"

export const DAY = 86_400_000
export interface InviteOptions {
  readonly days: 1 | 7 | 30
  /** null: no limit. */
  readonly uses: number | null
}
export const USUAL: InviteOptions = { days: 7, uses: null }
/** Mine, without a limit, and good for more than a day: it can be sent as it is. */
export const usable = (list: ReadonlyArray<Invite>, me: string | undefined, now: number) =>
  list.find((i) => i.createdBy === me && i.maxUses === null && i.expiresAt > now + DAY)
