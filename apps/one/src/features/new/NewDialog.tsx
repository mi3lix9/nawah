// New Chat: a person first, then what else can start. A Group, a Bot, a Channel, a Room and
// an invite have sheets of their own. Open while `ui.newOpen`.
import { can, channelsOn, homeGroup, isWorkspace, presenceOf, shownName, type Store } from "@nawah/client"
import type { PersonWithStatus } from "@nawah/contracts"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { conversationHref, navigate } from "../../app/nav.ts"
import { getUi, openNewBot, openSheet, setDraft, setUi, type Sheet as SheetOf } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import {
  Empty,
  Failed,
  type IconName,
  Row,
  RowGroup,
  SearchPill,
  Section,
  Sheet,
  SkeletonRows,
  useToast,
} from "../../ui/index.ts"
import { typeAhead } from "../conversation/composer/ahead" // no extension: the platform file wins
import { focusComposer } from "../conversation/composer/send.ts"
import { loadContactsList } from "../privacy/actions.ts"
import { recentPeople } from "./recent.ts"
import { PersonAvatar } from "../shell/avatars.tsx"

const close = () => setUi({ newOpen: false })

type Search =
  | { readonly _tag: "none" }
  | { readonly _tag: "loading" }
  | { readonly _tag: "failed" }
  | { readonly _tag: "found"; readonly people: ReadonlyArray<PersonWithStatus> }

/** People on this server by name or @handle, from two characters on; a late answer to older words is dropped. */
const usePeopleSearch = (query: string) => {
  const session = useSession()
  const [search, setSearch] = useState<Search>({ _tag: "none" })
  const [turn, setTurn] = useState(0)
  const q = query.trim()
  useEffect(() => {
    if (q.length < 2) return setSearch({ _tag: "none" })
    let live = true
    setSearch((s) => (s._tag === "found" ? s : { _tag: "loading" }))
    const timer = setTimeout(
      () =>
        session.call("people.search", { query: q, limit: 20 }).then(
          (people) => live && setSearch({ _tag: "found", people }),
          () => live && setSearch({ _tag: "failed" }),
        ),
      150,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [session, q, turn])
  return { search, again: () => setTurn((n) => n + 1) }
}

/** Finding someone: recent chats and Contacts, or what the words find on the server. */
const People = ({
  onPick,
  starts,
}: {
  onPick: (p: PersonWithStatus) => void
  /** Over the people, until something is typed. */
  starts?: ReactNode
}) => {
  const { store } = useSessionState()
  const session = useSession()
  const [query, setQuery] = useState("")
  const { search, again } = usePeopleSearch(query)
  useEffect(() => void loadContactsList(session).catch(() => {}), [session])
  const recent = recentPeople(store)
  const known = new Set(recent.map((p) => p.person.id))
  const contacts = store.contacts.filter((p) => !known.has(p.person.id))
  const row = (p: PersonWithStatus) => {
    const shared = {
      label: <span dir="auto">{shownName(p.person)}</span>,
      sub: iso(`@${p.person.handle}`),
      lead: <PersonAvatar person={p.person} size={40} dot={presenceOf(store, p)} />,
    }
    return <Row key={p.person.id} {...shared} flat onClick={() => onPick(p)} />
  }
  const group = (title: string, people: ReadonlyArray<PersonWithStatus>) =>
    people.length === 0 ? null : (
      <Section title={title}>
        <RowGroup className="bg-field">{people.map(row)}</RowGroup>
      </Section>
    )
  return (
    <>
      <SearchPill label={t("new.searchPeople")} placeholder={t("newp.find")} value={query} onChange={setQuery} />
      {query.trim() === "" ? (
        <>
          {starts}
          {group(t("newp.recent"), recent)}
          {group(t("newp.contacts"), contacts)}
          {recent.length + contacts.length === 0 ? (
            <p className="m-0 px-4 py-6 text-center text-sub text-muted">{t("newp.nobodyYet")}</p>
          ) : null}
        </>
      ) : search._tag === "failed" ? (
        <Failed title={t("newp.failed")} onRetry={again} />
      ) : search._tag === "loading" ? (
        <SkeletonRows rows={3} photo />
      ) : search._tag === "none" ? null : search.people.length === 0 ? (
        <div role="status">
          <Empty icon="search" title={t("newp.noneTitle")} text={t("newp.noneText")} />
        </div>
      ) : (
        group(t("newp.onServer"), search.people)
      )}
    </>
  )
}

/** What else can start here, by what I may do on this server. */
const startsOf = (store: Store, invite: () => void) => {
  const home = homeGroup(store)
  const sheet = (label: string, sub: string, icon: IconName, to: SheetOf) => ({
    label,
    sub,
    icon,
    go: () => {
      close()
      openSheet(to)
    },
  })
  return [
    // A company's people come by its own invite.
    home || isWorkspace(store)
      ? null
      : {
          label: t("invite.title"),
          sub: t("invite.sub"),
          icon: "userPlus" as const,
          go: invite,
        },
    home && can(home.myPermissions, "CreateInvites")
      ? sheet(t("group.invite"), t("newp.invite"), "userPlus", { _tag: "AddMembers", groupId: home.group.id })
      : null,
    store.myServer.canCreateGroups
      ? {
          label: t("newGroup"),
          sub: t(isWorkspace(store) ? "newp.groupCompany" : "newp.group"),
          icon: "users" as const,
          go: () => {
            close()
            openSheet({ _tag: "NewGroup" })
          },
        }
      : null,
    home && can(home.myPermissions, "ManageRooms")
      ? sheet(t("list.addRoom"), t("newp.room"), "hash", { _tag: "AddRoom", groupId: home.group.id })
      : null,
    store.myServer.canCreateBots
      ? { label: t("newBot"), sub: t("newp.bot"), icon: "bot" as const, go: () => openNewBot() }
      : null,
    channelsOn(store) ? sheet(t("channel.new"), t("newp.channel"), "megaphone", { _tag: "NewChannel" }) : null,
    channelsOn(store) ? sheet(t("channel.find"), t("newp.findChannel"), "search", { _tag: "FindChannel" }) : null,
  ].filter((x) => x !== null)
}

const body = "flex shrink-0 flex-col gap-3 px-3 pb-4"

const NewChat = () => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const opening = useRef(false)
  const open = (p: PersonWithStatus) => {
    if (opening.current) return
    opening.current = true
    // Whoever picks a person here wants to write: the box takes the keyboard as soon as it is there, and what is typed
    // until then is in it.
    let typed = ""
    let to: string | null = null
    const stop = typeAhead((letter) => {
      if (to === null) typed = letter === "" ? typed.slice(0, -1) : typed + letter
      else {
        const draft = getUi().drafts[to] ?? ""
        setDraft(to, letter === "" ? draft.slice(0, -1) : draft + letter)
      }
    })
    session.call("chats.open", { personId: p.person.id }).then(
      (c) => {
        close()
        to = c.id
        if (typed !== "") setDraft(c.id, (getUi().drafts[c.id] ?? "") + typed)
        void navigate(conversationHref(c.id))
        focusComposer(c.id)
      },
      (e: Error) => {
        opening.current = false
        stop()
        toast(e.message)
      },
    )
  }
  return (
    <div className={body}>
      <People
        onPick={open}
        starts={
          <RowGroup className="bg-field">
            {startsOf(store, () => {
              close()
              openSheet({ _tag: "MyInvite" })
            }).map((s) => (
              <Row key={s.label} label={s.label} sub={s.sub} icon={s.icon} onClick={s.go} />
            ))}
          </RowGroup>
        }
      />
    </div>
  )
}

export const NewDialog = () => (
  <Sheet open label={t("newChat")} title={t("newChat")} onCancel={close} className="md:w-105">
    <NewChat />
  </Sheet>
)
