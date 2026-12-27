// The Members of a Group or a Room as one flat list to scroll: headings and rows. Pure; both member screens draw it.
import { hoistedBlocks, presenceOf, sameId, shownName, type Store } from "@nawah/client"
import type { BotWithStatus, GroupMember, PersonWithStatus, Presence, Role } from "@nawah/contracts"

export type Member =
  | {
      readonly kind: "person"
      readonly id: string
      readonly name: string
      readonly handle: string
      readonly p: PersonWithStatus
      readonly role: GroupMember["role"]
      /** No heading says their role: the row does. */
      readonly tagged?: true
      readonly presence: Presence
    }
  | {
      readonly kind: "bot"
      readonly id: string
      readonly name: string
      readonly handle: string
      readonly b: BotWithStatus
    }

export type MemberItem =
  | {
      readonly kind: "head"
      readonly key: string
      /** One of the app's own headings, or null for a role shown together: `role` has its name. */
      readonly title: "owner" | "admins" | "online" | "notOnline" | "bots" | "members" | null
      readonly role: Role | null
      /** null: the list has only some of them. */
      readonly count: number | null
    }
  | {
      readonly kind: "member"
      readonly key: string
      readonly m: Member
      readonly first: boolean
      readonly last: boolean
    }

const byName = new Intl.Collator(undefined, { sensitivity: "base" })

/**
 * The owner and the admins first, wherever they are; of the others, who is here now under the highest role that is
 * shown together, then Online, Not online, and the Bots. Names sort within each. `find` looks in names and handles.
 */
export const memberItems = (
  store: Store,
  list: { readonly people: ReadonlyArray<PersonWithStatus>; readonly bots: ReadonlyArray<BotWithStatus> },
  /** Who is known to be in the Group (`knownMembers`): anyone else is left out. Empty for a conversation without one. */
  members: ReadonlyArray<GroupMember>,
  roles: ReadonlyArray<Role>,
  find = "",
  /** The Group has more people than `members` says: nobody is left out, and no heading says how many it has. */
  capped = false,
): ReadonlyArray<MemberItem> => {
  const q = find.trim().replace(/^@/, "").toLowerCase()
  const of = new Map(members.map((m) => [m.memberId as string, m]))
  const here = (id: string) => capped || of.size === 0 || of.has(id)
  const matches = (m: Member) => q === "" || m.name.toLowerCase().includes(q) || m.handle.toLowerCase().includes(q)
  const sorted = <M extends Member>(ms: ReadonlyArray<M>) =>
    ms.filter((m) => here(m.id) && matches(m)).sort((a, b) => byName.compare(a.name, b.name))
  const people = sorted(
    list.people.map((p) => ({
      kind: "person" as const,
      id: p.person.id as string,
      name: shownName(p.person),
      handle: p.person.handle,
      p,
      role: of.get(p.person.id)?.role ?? ("member" as const),
      presence: presenceOf(store, p),
    })),
  )
  const bots = sorted(
    list.bots.map((b) => ({
      kind: "bot" as const,
      id: b.bot.id as string,
      name: b.bot.displayName,
      handle: b.bot.handle,
      b,
    })),
  )
  const others = people.filter((m) => m.role === "member")
  const { blocks, rest } = hoistedBlocks(
    roles,
    others.filter((m) => m.presence !== "offline").map((m) => ({ m, roleIds: of.get(m.id)?.roleIds ?? [] })),
  )
  const items: Array<MemberItem> = []
  const add = (
    key: string,
    title: "owner" | "admins" | "online" | "notOnline" | "bots" | null,
    ms: ReadonlyArray<Member>,
    role: Role | null = null,
  ) => {
    if (ms.length === 0) return
    items.push({ kind: "head", key, title, role, count: capped ? null : ms.length })
    for (const [i, m] of ms.entries())
      items.push({ kind: "member", key: m.id, m, first: i === 0, last: i === ms.length - 1 })
  }
  add(
    "owner",
    "owner",
    people.filter((m) => m.role === "owner"),
  )
  add(
    "admins",
    "admins",
    people.filter((m) => m.role === "admin"),
  )
  for (const b of blocks)
    add(
      `role:${b.role.id}`,
      null,
      b.members.map((x) => x.m),
      b.role,
    )
  add(
    "online",
    "online",
    rest.map((x) => x.m),
  )
  add(
    "notOnline",
    "notOnline",
    others.filter((m) => m.presence === "offline"),
  )
  add("bots", "bots", bots)
  return items
}

/** A Room's details: who is in it on one card, me first; only a role that is shown together keeps its own heading. */
export const detailItems = (
  store: Store,
  items: ReadonlyArray<MemberItem>,
  capped: boolean,
): ReadonlyArray<MemberItem> => {
  const own: Array<MemberItem> = []
  const rest: Array<Member> = []
  let role = false
  for (const x of items) {
    if (x.kind === "head") {
      role = x.role !== null
      if (role) own.push(x)
    } else if (role) own.push(x)
    else rest.push(x.m)
  }
  rest.sort((a, b) => Number(isMe(store, b)) - Number(isMe(store, a)))
  return [
    ...(rest.length === 0
      ? []
      : [
          {
            kind: "head" as const,
            key: "members",
            title: "members" as const,
            role: null,
            count: capped ? null : rest.length,
          },
        ]),
    ...rest.map((m, i) => ({
      kind: "member" as const,
      key: m.id,
      m,
      first: i === 0,
      last: i === rest.length - 1,
    })),
    ...own,
  ]
}

export const isMe = (store: Store, m: Member) => sameId(m.id, store.me?.person.id)

/** A large Group's members as they came from the server, under one heading; the owner and the admins are tagged. */
export const pageItems = (
  store: Store,
  list: Parameters<typeof memberItems>[1],
  members: ReadonlyArray<GroupMember>,
  order: ReadonlyArray<string>,
  total: number,
): ReadonlyArray<MemberItem> => {
  const by = new Map(
    memberItems(store, list, members, []).flatMap((x) => (x.kind === "member" ? [[x.m.id, x.m] as const] : [])),
  )
  const rows = order.flatMap((id) => by.get(id) ?? [])
  if (rows.length === 0) return []
  return [
    { kind: "head", key: "members", title: "members", role: null, count: total },
    ...rows.map((m, i) => ({
      kind: "member" as const,
      key: m.id,
      m: m.kind === "person" ? { ...m, tagged: true as const } : m,
      first: i === 0,
      last: i === rows.length - 1,
    })),
  ]
}

/** Everyone in the list by name, without headings: for picking someone. */
export const memberRows = (items: ReadonlyArray<MemberItem>): ReadonlyArray<Member> =>
  items.flatMap((x) => (x.kind === "member" ? [x.m] : [])).sort((a, b) => byName.compare(a.name, b.name))
