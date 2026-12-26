// The list over the composer while a word is being typed: @ people, Bots, Rooms and roles, # tags, $ what a Bot can do,
// : stickers by name. One list, whatever is in it; the composer draws it (./OfferList.tsx) and gives it the arrow keys.
import {
  applyMention,
  applySkill,
  applyTag,
  botWho,
  contactIds,
  groupMentionCandidates,
  mentionCandidates,
  mentionQuery,
  roleHex,
  roomLinkCandidates,
  skillCandidates,
  skillQuery,
  stickerCandidates,
  stickerLibrary,
  stickerQuery,
  type Store,
  tagQuery,
  type Who,
  whoOf,
} from "@nawah/client"
import { type BotSkill, type BotWithStatus, findHashtags, findMentionTokens, type Sticker } from "@nawah/contracts"
import { type ReactNode, useEffect, useMemo, useState } from "react"
import { t } from "../../../i18n.ts"
import { useSession } from "../../../session/provider.tsx"
import { Icon } from "../../../ui/index.ts"
import { RoleDot, roleInk } from "../../group/roles/parts.tsx"
import { useRoles } from "../../group/roles/useRoles.ts"
import { WhoAvatar } from "../../shell/avatars.tsx"
import { StickerPicture } from "../../stickers/Sticker.tsx"

export interface Offer {
  readonly key: string
  readonly lead: ReactNode
  readonly label: ReactNode
  readonly sub?: string | null
  /** The draft with it in place; or what picking it does. */
  readonly pick: { readonly text: string } | { readonly sticker: Sticker; readonly start: number }
}
export interface Offers {
  readonly title: string
  readonly list: ReadonlyArray<Offer>
  /** What was typed, when nothing here is called that. */
  readonly nothing: string | null
  /** Where the word starts: Escape closes the list for this word only. */
  readonly start: number
}

/** The Room a conversation is, with its Group's id; undefined for a Chat. */
export const roomOf = (store: Store, conversationId: string) => {
  for (const view of Object.values(store.groups)) {
    const room = view.rooms.find((r) => r.room.conversationId === conversationId)
    if (room) return { groupId: view.group.id as string, room: room.room }
  }
  return undefined
}

const membersOf = (store: Store, dir: ReadonlyMap<string, Who>, conversationId: string) => {
  const members = store.conversations[conversationId]?.members
  return members
    ? [...members.people.map((p) => whoOf(dir, p.person.id)), ...members.bots.map((b) => whoOf(dir, b.bot.id))]
    : []
}

/** Bots that aren't here but may answer (`bots.guests`), by handle, as the server offered them. */
const guestsSeen = new Map<string, Who>()

/** The guest Bots the server offers for this @query here, once typing pauses; null until it answers. */
const useGuests = (conversationId: string | null, query: string | null): ReadonlyArray<Who> | null => {
  const session = useSession()
  const [found, setFound] = useState<{ key: string; bots: ReadonlyArray<BotWithStatus> } | null>(null)
  const key = `${conversationId}\n${query}`
  useEffect(() => {
    if (conversationId === null || query === null) return
    let live = true
    const timer = setTimeout(() => {
      session
        .call("bots.guests", { conversationId: conversationId as never, query, limit: 5 })
        // Without an answer, the members are what there is.
        .catch(() => [])
        .then((bots) => {
          for (const b of bots) guestsSeen.set(b.bot.handle, botWho(b))
          if (live) setFound({ key, bots })
        })
    }, 150)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [session, conversationId, query, key])
  return found?.key === key ? found.bots.map(botWho) : null
}

/** The Bot the draft calls that isn't in this conversation. */
export const guestIn = (store: Store, conversationId: string, draft: string): Who | undefined => {
  const here = new Set(store.conversations[conversationId]?.members.bots.map((b) => b.bot.handle as string))
  return findMentionTokens(draft).flatMap((x) => (here.has(x.handle) ? [] : (guestsSeen.get(x.handle) ?? [])))[0]
}

/**
 * The Bots whose skills `$` lists: the Bot of a Bot Chat; elsewhere the Bots the draft @mentions, else the Bots in
 * the conversation. At most 3.
 */
const skillBots = (store: Store, dir: ReadonlyMap<string, Who>, conversationId: string, draft: string) => {
  const bots = store.conversations[conversationId]?.members.bots.map((b) => whoOf(dir, b.bot.id)) ?? []
  const byHandle = new Map([...dir.values()].filter((w) => w.bot).map((w) => [w.handle, w]))
  const named = findMentionTokens(draft).flatMap((tok) => byHandle.get(tok.handle) ?? [])
  return [...new Map((named.length > 0 ? named : bots).map((w) => [w.id, w])).values()].slice(0, 3)
}

/** Skills by Bot, kept 2 minutes: a person types `$` often, and asking means a round trip to the Bot's computer. */
const skillCache = new Map<string, { readonly at: number; readonly skills: ReadonlyArray<BotSkill> }>()
const SKILLS_TTL = 2 * 60_000

const useSkills = (bots: ReadonlyArray<Who>, open: boolean) => {
  const session = useSession()
  const [, setLoaded] = useState(0)
  const ids = bots.map((b) => b.id).join(",")
  useEffect(() => {
    if (!open) return
    let live = true
    for (const id of ids ? ids.split(",") : []) {
      const hit = skillCache.get(id)
      if (hit && Date.now() - hit.at < SKILLS_TTL) continue
      session
        .call("bots.skills", { botId: id as never })
        .then((skills) => {
          skillCache.set(id, { at: Date.now(), skills })
          if (live) setLoaded((n) => n + 1)
        })
        .catch(() => {})
    }
    return () => {
      live = false
    }
  }, [session, ids, open])
  return open
    ? bots.flatMap((b) => (skillCache.get(b.id)?.skills ?? []).map((sk) => ({ botId: b.id, botName: b.name, ...sk })))
    : []
}

/** The tags of the messages loaded here (all Rooms of the Group), the most used first. */
const tagsHere = (store: Store, conversationId: string, groupId: string | undefined) => {
  const places = groupId ? store.groups[groupId]!.rooms.map((r) => r.room.conversationId as string) : [conversationId]
  const used = new Map<string, number>()
  for (const id of places)
    for (const m of store.messages[id] ?? [])
      if (m.deletedAt === null) for (const x of findHashtags(m.body)) used.set(x.tag, (used.get(x.tag) ?? 0) + 1)
  return [...used].sort((a, b) => b[1] - a[1]).map(([tag]) => tag)
}

const Square = ({ children }: { children: ReactNode }) => (
  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-field">{children}</span>
)

export const useOffers = (
  store: Store,
  dir: ReadonlyMap<string, Who>,
  conversationId: string | null,
  draft: string,
): Offers | null => {
  const q = mentionQuery(draft)
  const sq = q ? null : skillQuery(draft)
  const tq = q || sq ? null : tagQuery(draft)
  const stq = q || sq || tq ? null : stickerQuery(draft)
  const at = conversationId ? roomOf(store, conversationId) : undefined
  const guests = useGuests(q ? conversationId : null, q?.query ?? null)
  useRoles(at?.groupId)
  const bots = conversationId && sq ? skillBots(store, dir, conversationId, draft) : []
  const skills = useSkills(bots, sq !== null)
  const typingTag = tq !== null
  // Reads every loaded message: once as the # is typed, not at each letter.
  const tags = useMemo(
    () => (typingTag && conversationId ? tagsHere(store, conversationId, at?.groupId) : []),
    [typingTag, conversationId],
  )
  if (!conversationId) return null

  if (q) {
    const mention = (name: string) => ({ text: applyMention(draft, q.start, name) })
    const list: ReadonlyArray<Offer> = [
      ...(at ? groupMentionCandidates(store, at.groupId, at.room.id, q.query).slice(0, 6) : []).map((g) => ({
        key: `g:${g.kind}:${g.name}`,
        lead: (
          <Square>
            {g.role ? <RoleDot role={g.role} /> : <Icon name={g.kind === "room" ? "hash" : "users"} size={18} />}
          </Square>
        ),
        label:
          g.role && roleHex(g.role.color) ? <span style={{ color: roleInk(g.role) }}>@{g.name}</span> : `@${g.name}`,
        sub: t(
          g.kind === "role" ? "perm.mention.role" : g.kind === "room" ? "perm.mention.room" : "perm.mention.everyone",
        ),
        pick: mention(g.name),
      })),
      ...mentionCandidates(
        membersOf(store, dir, conversationId),
        q.query,
        store.me?.person.id ?? null,
        guests ?? [],
        contactIds(store),
      ).map((w) => ({
        key: w.id,
        lead: <WhoAvatar who={w} size={36} />,
        label: w.name,
        sub: w.guest ? t(at ? "write.guest" : "write.guestChat") : `@${w.handle}`,
        pick: mention(w.handle),
      })),
      ...(at
        ? roomLinkCandidates(store.groups[at.groupId]?.rooms.map((r) => r.room) ?? [], q.query, at.room.id)
        : []
      ).map((r) => ({
        key: `r:${r.id}`,
        lead: <Square>{r.icon ?? <Icon name="hash" size={18} />}</Square>,
        label: r.name,
        sub: t("write.room"),
        pick: mention(r.name),
      })),
    ]
    return {
      title: t("write.people"),
      list,
      nothing: list.length === 0 && q.query !== "" && guests !== null ? `@${q.query}` : null,
      start: q.start,
    }
  }
  if (sq) {
    const list = skillCandidates(skills, sq.query).map((sk) => ({
      key: `s:${sk.botId}:${sk.name}`,
      lead: (
        <Square>
          <Icon name="wrench" size={18} />
        </Square>
      ),
      label: <span dir="ltr">${sk.name}</span>,
      sub: bots.length > 1 ? [sk.botName, sk.description].filter(Boolean).join(" · ") : sk.description,
      pick: { text: applySkill(draft, sq.start, sk.name) },
    }))
    return {
      title: bots.length === 1 ? t("write.canDo", { name: bots[0]!.name }) : t("write.canDoAll"),
      list,
      nothing: list.length === 0 && skills.length > 0 ? `$${sq.query}` : null,
      start: sq.start,
    }
  }
  if (tq)
    return {
      title: t(at ? "write.tags" : "write.tagsHere"),
      list: tags
        .filter((tag) => tag.toLowerCase().startsWith(tq.query) && tag.toLowerCase() !== tq.query)
        .slice(0, 8)
        .map((tag) => ({
          key: `t:${tag}`,
          lead: (
            <Square>
              <Icon name="hash" size={18} />
            </Square>
          ),
          label: `#${tag}`,
          pick: { text: applyTag(draft, tq.start, tag) },
        })),
      // A tag that isn't there yet is a new one.
      nothing: null,
      start: tq.start,
    }
  if (stq) {
    const lib = stickerLibrary(store)
    return {
      title: t("write.byName"),
      list: stickerCandidates(lib, stq.query).map((x) => ({
        key: x.id,
        lead: <StickerPicture sticker={x} size={36} />,
        label: <span dir="ltr">:{x.name}:</span>,
        sub: x.tags.join(" "),
        pick: { sticker: x, start: stq.start },
      })),
      nothing: null,
      start: stq.start,
    }
  }
  return null
}
