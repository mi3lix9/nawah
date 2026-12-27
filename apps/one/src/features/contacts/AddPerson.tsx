// Find people on this server: a tap opens the chat, Add puts them in my Contacts.
import { inviteOf, isContact, shownName } from "@nawah/client"
import type { PersonWithStatus } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, Empty, Failed, Row, RowGroup, SearchPill, Section, Sheet, SkeletonRows } from "../../ui/index.ts"
import { ringInside } from "../../ui/press.ts"
import { PersonAvatar } from "../shell/avatars.tsx"
import { usePersonActions } from "./actions.ts"
import { LinkedPerson } from "./LinkedPerson.tsx"

/** Long enough that a name isn't asked for letter by letter. */
const PAUSE = 250
type Found = ReadonlyArray<PersonWithStatus> | "loading" | "failed" | null

export const AddPerson = ({
  open,
  onClose,
  query: first = "",
}: {
  open: boolean
  onClose: () => void
  query?: string
}) => {
  const session = useSession()
  const { store, connection } = useSessionState()
  const act = usePersonActions()
  const [query, setQuery] = useState(first)
  const [found, setFound] = useState<Found>(null)
  const [tries, setTries] = useState(0)
  const [adding, setAdding] = useState<string | null>(null)
  const offline = connection === "offline"
  const invite = inviteOf(query)
  const code = invite?.kind === "person" ? invite.code : null
  const q = code === null ? query.trim().replace(/^@/, "") : ""
  useEffect(() => {
    if (q.length < 2 || offline) return setFound(null)
    let live = true
    setFound((was) => (Array.isArray(was) ? was : "loading"))
    const timer = setTimeout(
      () =>
        session.call("people.search", { query: q.slice(0, 60), limit: 30 }).then(
          (people) => live && setFound(people),
          () => live && setFound("failed"),
        ),
      PAUSE,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [session, q, offline, tries])
  const me = store.me?.person.id
  return (
    <Sheet open={open} onCancel={onClose} label={t("con.find")} title={t("con.find")} className="md:max-w-110">
      <div className="flex min-h-80 flex-auto flex-col px-3 pb-3">
        <SearchPill
          label={t("con.findField")}
          value={query}
          onChange={setQuery}
          maxLength={300}
          autoComplete="off"
          data-autofocus=""
        />
        {offline ? (
          <Empty icon="offline" title={t("con.offlineTitle")} text={t("con.findOffline")} />
        ) : code !== null ? (
          <LinkedPerson key={code} code={code} />
        ) : found === null ? (
          <p className="m-0 px-2 py-4 text-sub text-ink-2">{t("con.findHow")}</p>
        ) : found === "loading" ? (
          <SkeletonRows rows={3} photo />
        ) : found === "failed" ? (
          <Failed onRetry={() => setTries((n) => n + 1)} />
        ) : found.length === 0 ? (
          <Empty icon="search" title={t("con.findNone", { q: iso(q) })} />
        ) : (
          <ul aria-label={t("con.find")} className="m-0 flex list-none flex-col p-0 pt-2">
            {(found as ReadonlyArray<PersonWithStatus>)
              .filter((p) => p.person.id !== me)
              .map((p) => {
                const name = shownName(p.person)
                return (
                  <li key={p.person.id} className="flex items-center gap-2">
                    <button
                      type="button"
                      className={cn(
                        "flex min-h-row min-w-0 flex-1 items-center gap-3 rounded-control px-2 py-1.5 text-start",
                        "hover:bg-[color-mix(in_srgb,var(--ink)_6%,transparent)]",
                        ringInside,
                      )}
                      onClick={() => void act.message(p.person.id)}
                    >
                      <PersonAvatar person={p.person} size={46} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span dir="auto" className="w-full truncate text-name leading-snug font-medium">
                          {name}
                        </span>
                        <span className="w-full truncate text-sub leading-snug text-muted">
                          {iso(`@${p.person.handle}`)}
                        </span>
                      </span>
                    </button>
                    {isContact(store, p.person.id) ? null : (
                      <Button
                        aria-label={t("con.addName", { name: iso(name) })}
                        busy={adding === p.person.id}
                        onClick={() => {
                          setAdding(p.person.id)
                          void act.add(p).finally(() => setAdding(null))
                        }}
                      >
                        {t("prof.add")}
                      </Button>
                    )}
                  </li>
                )
              })}
          </ul>
        )}
        {offline || code !== null ? null : (
          <div className="mt-auto [--bubble:var(--field)]">
            <Section title={t("con.notHere")}>
              <RowGroup>
                <Row
                  icon="link"
                  label={t("con.someone")}
                  sub={t("con.someoneSub")}
                  onClick={() => openSheet({ _tag: "InvitePerson" })}
                />
              </RowGroup>
            </Section>
          </div>
        )}
      </div>
    </Sheet>
  )
}
