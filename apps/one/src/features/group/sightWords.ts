// What a change of who sees a Room does to people, in sentences. Pure; `sight.tsx` asks with them.
import type { SightChange } from "@nawah/client"
import { intlTag, locale } from "@nawah/ui/i18n"
import { iso, t } from "../../i18n.ts"

const NAMED = 3

const listed = (names: ReadonlyArray<string>) =>
  new Intl.ListFormat(intlTag() ?? locale(), { type: "conjunction" }).format(names)

/** The first few names, then how many more. */
const some = (names: ReadonlyArray<string>, more: "gs.sight.morePeople" | "gs.sight.moreRooms") =>
  names.length <= NAMED + 1
    ? listed(names)
    : listed([...names.slice(0, NAMED), t(more, { count: names.length - NAMED })])

export interface SightNames {
  readonly role: (id: string) => string
  readonly member: (id: string) => string
}

const whoOf = (x: { readonly roles: ReadonlyArray<string>; readonly members: ReadonlyArray<string> }, n: SightNames) =>
  some(
    [
      ...x.roles.map((id) => t("gs.sight.role", { name: iso(n.role(id)) })),
      ...x.members.map((id) => iso(n.member(id))),
    ],
    "gs.sight.morePeople",
  )
const any = (x: { readonly roles: ReadonlyArray<string>; readonly members: ReadonlyArray<string> }) =>
  x.roles.length + x.members.length > 0

/** `rooms`: their names, all with this same change. */
const sentences = (c: SightChange, rooms: ReadonlyArray<string>, n: SightNames): ReadonlyArray<string> => {
  const at = {
    rooms: some(
      rooms.map((r) => iso(`#${r}`)),
      "gs.sight.moreRooms",
    ),
  }
  return [
    ...(c.gains.all ? [t("gs.sight.gainAll", at)] : []),
    ...(any(c.gains) ? [t("gs.sight.gainSome", { who: whoOf(c.gains, n), ...at })] : []),
    ...(c.loses.all
      ? [any(c.keep) ? t("gs.sight.keepSome", { who: whoOf(c.keep, n), ...at }) : t("gs.sight.keepNone", at)]
      : []),
    ...(any(c.loses) ? [t("gs.sight.loseSome", { who: whoOf(c.loses, n), ...at })] : []),
  ]
}

export const sightWords = (
  changes: ReadonlyArray<{ readonly room: string; readonly change: SightChange }>,
  names: SightNames,
): string => {
  // Rooms with the same change are told together.
  const alike = new Map<string, { change: SightChange; rooms: Array<string> }>()
  for (const { room, change } of changes) {
    const key = JSON.stringify(change)
    const known = alike.get(key)
    if (known) known.rooms.push(room)
    else alike.set(key, { change, rooms: [room] })
  }
  const all = changes.map((x) => x.change)
  return [
    ...[...alike.values()].flatMap((x) => sentences(x.change, x.rooms, names)),
    ...(all.some((c) => c.loses.all || any(c.loses)) ? [t("gs.sight.inbox")] : []),
    ...(all.some((c) => c.me === "loses") ? [t("gs.sight.me")] : []),
  ].join(" ")
}
