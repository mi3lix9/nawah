// The invite links I made while the app is open. A link is made once and shown again, not made anew at every look.
import type { Invite } from "@nawah/contracts"
import type { Session } from "../../session/session.ts"

export const DAY = 86_400_000
export interface InviteOptions {
  readonly days: 1 | 7 | 30
  /** null: no limit. */
  readonly uses: number | null
}
export const USUAL: InviteOptions = { days: 7, uses: null }

const kept = new WeakMap<Session, Map<string, Promise<Invite>>>()

/** It would end within the hour: not one to send any more. */
const ending = (invite: Invite, now: number) => invite.expiresAt < now + DAY / 24

export const inviteFor = async (session: Session, groupId: string, o: InviteOptions): Promise<Invite> => {
  if (!kept.has(session)) kept.set(session, new Map())
  const mine = kept.get(session)!
  const key = `${groupId} ${o.days} ${o.uses}`
  const before = await mine.get(key)
  if (before && !ending(before, Date.now())) return before
  const made = session.call("groups.createInvite", {
    groupId: groupId as never,
    expiresInMs: o.days * DAY,
    maxUses: o.uses,
  })
  mine.set(key, made)
  made.catch(() => mine.delete(key))
  return made
}
