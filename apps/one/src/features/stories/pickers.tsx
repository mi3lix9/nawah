// Ticking people or Groups for a Story.
import { directory } from "@nawah/client"
import { useMemo, useState } from "react"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { Row, RowGroup, SearchPill } from "../../ui/index.ts"
import { GroupAvatar, WhoAvatar } from "../shell/avatars.tsx"

type Ids = ReadonlyArray<string>
interface Picking {
  readonly value: Ids
  readonly onChange: (ids: Ids) => void
}
const toggled = (value: Ids, id: string, on: boolean) => (on ? [...value, id] : value.filter((x) => x !== id))

/** As many as anybody looks through; the search finds the rest. */
const MOST = 60

/** People I know (Contacts, chats, Groups); those ticked come first. */
export const PeoplePicker = ({ value, onChange }: Picking) => {
  const { store } = useSessionState()
  const [query, setQuery] = useState("")
  const [first] = useState(() => new Set(value))
  const me = store.me?.person.id
  const people = useMemo(
    () =>
      [...directory(store).values()]
        .filter((w) => !w.bot && w.id !== me)
        .sort((a, b) => Number(first.has(b.id)) - Number(first.has(a.id)) || a.name.localeCompare(b.name)),
    [store, me, first],
  )
  const q = query.trim().toLowerCase().replace(/^@/, "")
  const found = q ? people.filter((p) => p.name.toLowerCase().includes(q) || p.handle.includes(q)) : people
  return (
    <div className="flex flex-col gap-2">
      <SearchPill label={t("story.searchPeople")} value={query} onChange={setQuery} />
      {found.length === 0 ? (
        <p role="status" className="m-0 py-6 text-center text-sub text-muted">
          {t("ch.noMatch")}
        </p>
      ) : (
        <RowGroup label={t("story.searchPeople")} className="bg-field">
          {found.slice(0, MOST).map((p) => (
            <Row
              key={p.id}
              lead={<WhoAvatar who={p} size={36} />}
              label={<bdi>{p.name}</bdi>}
              check={value.includes(p.id)}
              onToggle={(on) => onChange(toggled(value, p.id, on))}
            />
          ))}
        </RowGroup>
      )}
    </div>
  )
}

export const GroupPicker = ({ value, onChange }: Picking) => {
  const { store } = useSessionState()
  return (
    <RowGroup label={t("sto.chooseGroups")} className="bg-field">
      {store.home.flatMap((r) =>
        r.type === "group"
          ? [
              <Row
                key={r.group.id}
                lead={<GroupAvatar group={r.group} size={36} />}
                label={<bdi>{r.group.name}</bdi>}
                check={value.includes(r.group.id)}
                onToggle={(on) => onChange(toggled(value, r.group.id, on))}
              />,
            ]
          : [],
      )}
    </RowGroup>
  )
}
