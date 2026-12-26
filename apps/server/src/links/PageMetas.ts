import type { PageMeta } from "@nawah/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { OwnerSettingsRef } from "../config/ownerSettings.ts"
import { now } from "../util.ts"
import { Workspace } from "../workspace/Workspace.ts"

/** A page's card, and the PhotoStore key of its photo (null for none). */
export interface PageCard {
  readonly title: string
  readonly description: string
  readonly photo: { readonly key: string; readonly version: number } | null
  /** Nobody may keep it: a person's card is gone as soon as they replace their link or hide their photo. */
  readonly fresh?: boolean
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`
const joined = (...parts: Array<string | null>) => parts.filter((p) => p !== null && p.trim() !== "").join(" · ")

/** The Nawah web route a path names, the same rules as the app's `parseRoute`; null for anything else. */
export const pageOf = (path: string) => {
  let parts: Array<string>
  try {
    parts = path.split(/[?#]/)[0]!.split("/").filter(Boolean).map(decodeURIComponent)
  } catch {
    return null
  }
  const [a, b] = parts
  if (parts.length !== 2 || !b) return null
  if (a === "ch" || a === "feed") return { _tag: "Channel", channelId: b } as const
  if (a === "cj") return { _tag: "ChannelInvite", code: b } as const
  if (a === "join") return { _tag: "GroupInvite", code: b } as const
  if (a === "u") return { _tag: "PersonInvite", code: b } as const
  return null
}

/**
 * What a Nawah link shows when it is shared outside Nawah (`GET /api/og`). Only what anyone holding the link can
 * already see in the app without an account's rights: a public channel, and the channel or Group an invite code
 * opens (as `previewInvite` shows them), and the name behind a personal invite link, with the photo when everyone may
 * see it: to whoever has the link, also someone they blocked, since nobody is known to ask. Chats, rooms, threads and private channels by id answer null.
 */
export class PageMetas extends Context.Service<
  PageMetas,
  {
    card(path: string): Effect.Effect<PageCard | null>
  }
>()("@nawah/server/links/PageMetas") {
  static readonly layer = Layer.effect(
    PageMetas,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const workspace = yield* Workspace
      const { rules } = yield* OwnerSettingsRef

      const channel = (where: "id" | "invite") => (value: string) =>
        sql<{
          id: string
          name: string
          handle: string | null
          about: string | null
          photoUpdatedAt: number | null
          visibility: string
          subscribers: number
        }>`
          SELECT c.id, c.name, c.handle, c.about, c.photo_updated_at, c.visibility,
                 (SELECT count(*)::int FROM channel_members m WHERE m.channel_id = c.id) AS subscribers
          FROM channels c WHERE ${where === "id" ? sql`c.id = ${value}` : sql`c.invite_code = ${value}`}`.pipe(
          Effect.map(([row]) => row ?? null),
        )

      const card = Effect.fn("PageMetas.card")(function* (path: string) {
        const page = pageOf(path)
        if (page === null) return null
        switch (page._tag) {
          case "Channel":
          case "ChannelInvite": {
            if (!rules.channels) return null
            const ch =
              page._tag === "Channel" ? yield* channel("id")(page.channelId) : yield* channel("invite")(page.code)
            // By id, only a public channel: a private one opens to its subscribers alone.
            if (!ch || (page._tag === "Channel" && ch.visibility !== "public")) return null
            return {
              title: ch.name,
              description: joined(
                page._tag === "ChannelInvite" ? "Join this channel on Nawah" : null,
                ch.handle ? `@${ch.handle}` : null,
                plural(ch.subscribers, "subscriber", "subscribers"),
                ch.about,
              ),
              photo: ch.photoUpdatedAt === null ? null : { key: `channels/${ch.id}`, version: ch.photoUpdatedAt },
            }
          }
          case "PersonInvite": {
            // Nobody is known to ask, so a photo that is hidden from anyone by name is hidden here too.
            const [p] = yield* sql<{ id: string; displayName: string; photoUpdatedAt: number | null }>`
              SELECT a.id, a.display_name,
                CASE WHEN COALESCE(r.base, 'everybody') = 'everybody' AND COALESCE(r.deny, '[]'::jsonb) = '[]'::jsonb
                  THEN a.photo_updated_at END AS photo_updated_at
              FROM people p JOIN accounts a ON a.id = p.id
              LEFT JOIN privacy_rules r ON r.person_id = p.id AND r.key = 'photo'
              WHERE p.invite_code = ${page.code} AND ${workspace.isMember(sql`p.id`)}`
            if (!p) return null
            return {
              title: p.displayName,
              description: "Chat on Nawah",
              photo: p.photoUpdatedAt === null ? null : { key: `accounts/${p.id}`, version: p.photoUpdatedAt },
              fresh: true,
            }
          }
          case "GroupInvite": {
            const t = yield* now
            const [g] = yield* sql<{ id: string; name: string; photoUpdatedAt: number | null; members: number }>`
              SELECT g.id, g.name, g.photo_updated_at,
                     (SELECT count(*)::int FROM group_members m WHERE m.group_id = g.id) AS members
              FROM invites i JOIN groups g ON g.id = i.group_id
              WHERE i.code = ${page.code} AND i.stopped_at IS NULL AND i.expires_at > ${t} AND (i.max_uses IS NULL OR i.uses < i.max_uses)
                AND ${workspace.groupShown(sql`g.id`)}`
            if (!g) return null
            return {
              title: g.name,
              description: joined("Join this Group on Nawah", plural(g.members, "member", "members")),
              photo: g.photoUpdatedAt === null ? null : { key: `groups/${g.id}`, version: g.photoUpdatedAt },
            }
          }
        }
      }, Effect.orDie)

      return PageMetas.of({ card })
    }),
  )
}

/** The card as `GET /api/og` answers it: the photo as an absolute URL on this server. */
export const toPageMeta = (card: PageCard, path: string, publicUrl: string): PageMeta => ({
  title: card.title,
  description: card.description,
  image:
    card.photo === null
      ? null
      : `${publicUrl.replace(/\/$/, "")}/api/og/photo?path=${encodeURIComponent(path)}&v=${card.photo.version}`,
})
