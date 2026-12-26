// Invite links as people paste them, and what a server says about one before sign-in.
import type { PageMeta } from "@nawah/contracts"

export type InviteKind = "group" | "channel"
export interface Invite {
  readonly kind: InviteKind
  readonly code: string
  /** The server in the link ("https://chat.example"); null when only the code was pasted. */
  readonly origin: string | null
}

/** The invite in what someone pasted: a link to a Group or a Channel, with or without `https://`, or a Group's bare
 *  code; null when it is none of them. */
export const inviteOf = (typed: string): Invite | null => {
  const text = typed.trim()
  const link = /^(?:(https?:\/\/)?([^/\s]+))?\/(join|cj)\/([\w-]{1,64})\/?(?:[?#]\S*)?$/i.exec(text)
  if (link) {
    const [, scheme, host, path, code] = link
    return {
      kind: path!.toLowerCase() === "cj" ? "channel" : "group",
      code: code!,
      origin: host ? `${scheme?.toLowerCase() ?? "https://"}${host.toLowerCase()}` : null,
    }
  }
  return /^[\w-]{6,64}$/.test(text) ? { kind: "group", code: text, origin: null } : null
}

/** The address of an invite in the app. */
export const invitePath = (i: Pick<Invite, "kind" | "code">) =>
  `/${i.kind === "channel" ? "cj" : "join"}/${encodeURIComponent(i.code)}`

/** What a preview's English line says: "Join this Group on Nawah · 1,204 members", "… · 248 subscribers · About". */
export const inviteFacts = (meta: PageMeta): { readonly count: number | null; readonly about: string | null } => {
  const parts = meta.description.split(" · ")
  const at = parts.findIndex((p) => /^[\d,]+ (?:members?|subscribers?)$/.test(p))
  if (at < 0) return { count: null, about: null }
  return { count: Number(parts[at]!.replace(/\D/g, "")), about: parts.slice(at + 1).join(" · ") || null }
}
