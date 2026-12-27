// The rows of the Contacts tab. Pure.
import { shownName } from "@nawah/client"
import type { PersonWithStatus } from "@nawah/contracts"

export type ContactRow =
  | { readonly _tag: "heading"; readonly key: "online" | "others" | "all" }
  | { readonly _tag: "person"; readonly key: string; readonly p: PersonWithStatus }

/** Whose name, own name or @handle holds these words. */
export const contactsNamed = (people: ReadonlyArray<PersonWithStatus>, query: string) => {
  const q = query.trim().toLowerCase().replace(/^@/, "")
  return q === ""
    ? people
    : people.filter(({ person }) =>
        [shownName(person), person.displayName, person.handle].some((x) => x.toLowerCase().includes(q)),
      )
}

/** Those online first, under their own heading. `online` null: nobody knows (no connection). */
export const contactRows = (
  people: ReadonlyArray<PersonWithStatus>,
  online: ((p: PersonWithStatus) => boolean) | null,
): ReadonlyArray<ContactRow> => {
  const rows = (list: ReadonlyArray<PersonWithStatus>) =>
    list.map((p) => ({ _tag: "person" as const, key: p.person.id as string, p }))
  const now = online ? people.filter(online) : []
  const rest = now.length ? people.filter((p) => !online!(p)) : people
  return [
    ...(now.length ? [{ _tag: "heading" as const, key: "online" as const }, ...rows(now)] : []),
    ...(rest.length ? [{ _tag: "heading" as const, key: now.length ? ("others" as const) : ("all" as const) }] : []),
    ...rows(rest),
  ]
}
