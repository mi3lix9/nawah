// What an invite link leads to: another server, this one, or straight into its Group. Pure, for tests.
import { type Invite, inviteOf } from "@nawah/client"
import { homeHref } from "../../app/route.ts"
import type { Server } from "../../session/server.ts"
import type { Session } from "../../session/session.ts"
import { absoluteHref } from "../shell/platform.ts"

/** The other server's address when a link isn't for this one; null when it is, or can't be told. */
export const elsewhere = (invite: Invite, server: Server | null): string | null => {
  if (invite.origin === null || server?.kind !== "real") return null
  const host = (url: string) => new URL(url).host
  // In the browser the app may stand at another address than its server; links name the app's.
  const page = absoluteHref(homeHref)
  const here = [server.url, ...(page === homeHref ? [] : [page])].map(host)
  return here.includes(host(invite.origin)) ? null : host(invite.origin)
}

/** What was typed as a server: its address, and the invite when it was one's link. A bare code names no server, so it is
 *  read as an address. */
export const readServer = (typed: string): { readonly address: string; readonly invite: Invite | null } => {
  const invite = inviteOf(typed)
  return invite?.origin ? { address: invite.origin, invite } : { address: typed.trim(), invite: null }
}

/** Joins and gives the Group's id; someone who is in it already (signing up with the invite joined them) just gets it. */
export const joinGroup = (session: Pick<Session, "call">, code: string): Promise<string> =>
  session.call("groups.join", { code }).then(
    (group) => group.id,
    (e: Error & { readonly _tag?: string }) => {
      if (e._tag !== "Conflict") throw e
      return session.call("groups.previewInvite", { code }).then((p) => p.group.id)
    },
  )
