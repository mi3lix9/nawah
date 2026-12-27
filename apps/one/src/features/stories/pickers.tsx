// Ticking people or Groups for a Story.
import { directory, shownName, type Store } from "@nawah/client"
import { useEffect, useMemo, useState } from "react"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Failed, Row, RowGroup, SearchPill } from "../../ui/index.ts"
import { loadContactsList } from "../privacy/actions.ts"
import { GroupAvatar, WhoAvatar } from "../shell/avatars.tsx"

type Ids = ReadonlyArray<string>
interface Picking {
  readonly value: Ids
  /** One at a time: a list made from what is on screen would lose the tick before it. */
  readonly onTick: (id: string, on: boolean) => void
}

/** The directory names those I share a chat or a Group with (Bots and Channels too); my Contacts may be neither. */
const known = (store: Store) => {
  const all = new Map(directory(store))
  for (const { person } of store.contacts)
    all.set(person.id, {
      id: person.id,
      name: shownName(person),
      handle: person.handle,
      color: person.avatarColor,
      bot: false,
      photoUpdatedAt: person.photoUpdatedAt,
    })
  return all
}

/** As many as anybody looks through; the search finds the rest. */
const MOST = 60

/** People I know (Contacts, chats, Groups); those ticked come first. */
export const PeoplePicker = ({ value, onTick }: Picking) => {
  const session = useSession()
  const { store } = useSessionState()
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  // Those I have no chat with are only known once my Contacts are here.
  useEffect(() => {
    setFailed(false)
    loadContactsList(session).catch(() => setFailed(true))
  }, [session, tries])
  const [query, setQuery] = useState("")
  const [first] = useState(() => new Set(value))
  const me = store.me?.person.id
  const people = useMemo(
    () =>
      [...known(store).values()]
        .filter((w) => w.id.startsWith("p_") && w.id !== me)
        .sort((a, b) => Number(first.has(b.id)) - Number(first.has(a.id)) || a.name.localeCompare(b.name)),
    [store, me, first],
  )
  const q = query.trim().toLowerCase().replace(/^@/, "")
  const found = q ? people.filter((p) => p.name.toLowerCase().includes(q) || p.handle.includes(q)) : people
  return (
    <div className="flex flex-col gap-2">
      <SearchPill label={t("story.searchPeople")} value={query} onChange={setQuery} />
      {failed ? <Failed title={t("con.failed")} onRetry={() => setTries((n) => n + 1)} /> : null}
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
              onToggle={(on) => onTick(p.id, on)}
            />
          ))}
        </RowGroup>
      )}
    </div>
  )
}

export const GroupPicker = ({ value, onTick }: Picking) => {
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
                onToggle={(on) => onTick(r.group.id, on)}
              />,
            ]
          : [],
      )}
    </RowGroup>
  )
}
