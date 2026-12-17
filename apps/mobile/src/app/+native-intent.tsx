import { joinPath, parseInvite, rememberInvite } from "../features/group/invite.ts"

/**
 * Invite links (`nawah://join/<code>?server=…`, the web's `…/#/join/<code>`) open the Join screen.
 * Remembered too: signed out, Join can't open, so sign-in opens it after.
 */
export const redirectSystemPath = ({ path }: { path: string; initial: boolean }) => {
  const invite = parseInvite(path)
  if (!invite) return path
  rememberInvite(invite)
  return joinPath(invite)
}
