// Invite links as people paste them, and what a server says about one before sign-in.
import type { InviteEnd, PageMeta } from "@nawah/contracts"
import { Effect } from "effect"
import type { NawahClientShape, Offline } from "./NawahClient.ts"

/** To a Group, to a Channel, or a person's own link, which opens a Chat with them. */
export type InviteKind = "group" | "channel" | "person"
const PATHS = { group: "join", channel: "cj", person: "u" } as const
export interface Invite {
  readonly kind: InviteKind
  readonly code: string
  /** The server in the link ("https://chat.example"); null when only the code was pasted. */
  readonly origin: string | null
}

const isAddress = (url: string) => {
  try {
    return new URL(url).host !== ""
  } catch {
    return false
  }
}

/** The invite in what someone pasted: a link to a Group, a Channel or a person, with or without `https://`, or a Group's bare
 *  code; null when it is none of them. */
export const inviteOf = (typed: string): Invite | null => {
  const text = typed.trim()
  const link = /^(?:(https?:\/\/)?([^/\s]+))?\/(join|cj|u)\/([\w-]{1,64})\/?(?:[?#]\S*)?$/i.exec(text)
  if (link) {
    const [, scheme, host, path, code] = link
    const origin = host ? `${scheme?.toLowerCase() ?? "https://"}${host.toLowerCase()}` : null
    if (origin !== null && !isAddress(origin)) return null
    return {
      kind: ({ join: "group", cj: "channel", u: "person" } as const)[path!.toLowerCase() as "join" | "cj" | "u"],
      code: code!,
      origin,
    }
  }
  return /^[\w-]{6,64}$/.test(text) ? { kind: "group", code: text, origin: null } : null
}

/** The address of an invite in the app. */
export const invitePath = (i: Pick<Invite, "kind" | "code">) => `/${PATHS[i.kind]}/${encodeURIComponent(i.code)}`

/** What a preview's English line says: "Join this Group on Nawah · 1,204 members", "… · 248 subscribers · About". */
export const inviteFacts = (meta: PageMeta): { readonly count: number | null; readonly about: string | null } => {
  const parts = meta.description.split(" · ")
  const at = parts.findIndex((p) => /^[\d,]+ (?:members?|subscribers?)$/.test(p))
  if (at < 0) return { count: null, about: null }
  return { count: Number(parts[at]!.replace(/\D/g, "")), about: parts.slice(at + 1).join(" · ") || null }
}

/** A person, Group or Channel to draw (`Photo`). */
export interface InviteFace {
  readonly name: string
  /** null: the server didn't say; made from the name. */
  readonly color: string | null
  readonly image: string | null
}
/** An invite's page before sign-in, whatever it opens. */
export type InviteView =
  | (InviteFace & {
      readonly _tag: "Works"
      /** Members or Subscribers. */
      readonly count: number | null
      readonly about: string | null
      /** Who sent it, where the server says. */
      readonly by: InviteFace | null
    })
  | { readonly _tag: "Dead"; readonly why: InviteEnd }

const fromMeta = (meta: PageMeta | null): InviteView =>
  meta === null
    ? { _tag: "Dead", why: "unknown" }
    : { _tag: "Works", name: meta.title, color: null, image: meta.image, by: null, ...inviteFacts(meta) }

/** What an invite opens, or why it doesn't. A server from before Group cards says less, and only "unknown". */
export const lookUpInvite = (
  client: Pick<NawahClientShape, "inviteCard" | "invitePreview" | "channelInvitePreview" | "personInvitePreview">,
  { kind, code }: Pick<Invite, "kind" | "code">,
): Effect.Effect<InviteView, Offline> => {
  if (kind === "channel") return Effect.map(client.channelInvitePreview(code), fromMeta)
  if (kind === "person") return Effect.map(client.personInvitePreview(code), fromMeta)
  return Effect.flatMap(client.inviteCard(code), (card) => {
    if (card === null) return Effect.map(client.invitePreview(code), fromMeta)
    if (card._tag === "Dead") return Effect.succeed<InviteView>(card)
    const { group, invitedBy } = card
    return Effect.succeed<InviteView>({
      _tag: "Works",
      name: group.name,
      color: null,
      image: group.photo,
      count: group.memberCount,
      about: null,
      by: invitedBy && { name: invitedBy.name, color: invitedBy.avatarColor, image: invitedBy.photo },
    })
  })
}
