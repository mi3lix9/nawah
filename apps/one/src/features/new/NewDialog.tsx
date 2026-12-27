// New Chat: a person first, then what else can start. New Group is its second page. New Bot, New Channel, a Room and an
// invite have sheets of their own. Open while `ui.newOpen`; `ui.newKind` is the page.
import { can, channelsOn, homeGroup, isWorkspace, presenceOf, shownName, type Store } from "@nawah/client"
import type { PersonWithStatus } from "@nawah/contracts"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { conversationHref, groupHref, navigate } from "../../app/nav.ts"
import { openNewBot, openSheet, setUi, type Sheet as SheetOf, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import {
  Button,
  Empty,
  Failed,
  Field,
  Icon,
  type IconName,
  Row,
  RowGroup,
  SearchPill,
  Section,
  Sheet,
  SkeletonRows,
  useToast,
} from "../../ui/index.ts"
import { loadContactsList } from "../privacy/actions.ts"
import { InvitePage } from "./InvitePage.tsx"
import { PersonAvatar } from "../shell/avatars.tsx"

const close = () => setUi({ newOpen: false })

/** The people I wrote with last, newest first: suggestions before anything is typed. */
export const recentPeople = (store: Store, max = 6): ReadonlyArray<PersonWithStatus> =>
  store.home
    .flatMap((r) =>
      r.type === "conversation" && r.conversation.kind === "chat" && r.members.people[0]
        ? [{ p: r.members.people[0], at: r.lastMessage?.createdAt ?? 0 }]
        : [],
    )
    .sort((a, b) => b.at - a.at)
    .slice(0, max)
    .map((x) => x.p)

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

/** Finding someone: recent chats and Contacts, or what the words find on the server. `picked`: several, with a check. */
const People = ({
  picked,
  onPick,
  starts,
}: {
  picked?: ReadonlyArray<PersonWithStatus>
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
      sub: <span dir="ltr">{`@${p.person.handle}`}</span>,
      lead: <PersonAvatar person={p.person} size={40} dot={presenceOf(store, p)} />,
    }
    return picked ? (
      <Row
        key={p.person.id}
        {...shared}
        check={picked.some((x) => x.person.id === p.person.id)}
        onToggle={() => onPick(p)}
      />
    ) : (
      <Row key={p.person.id} {...shared} flat onClick={() => onPick(p)} />
    )
  }
  const group = (title: string, people: ReadonlyArray<PersonWithStatus>) =>
    people.length === 0 ? null : (
      <Section title={title}>
        <RowGroup>{people.map(row)}</RowGroup>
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
const startsOf = (store: Store) => {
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
          go: () => setUi({ newKind: "invite" }),
        },
    home && can(home.myPermissions, "CreateInvites")
      ? sheet(t("group.invite"), t("newp.invite"), "userPlus", { _tag: "AddMembers", groupId: home.group.id })
      : null,
    store.myServer.canCreateGroups
      ? { label: t("newGroup"), sub: t("newp.group"), icon: "users" as const, go: () => setUi({ newKind: "group" }) }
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
    session.call("chats.open", { personId: p.person.id }).then(
      (c) => {
        close()
        void navigate(conversationHref(c.id))
      },
      (e: Error) => {
        opening.current = false
        toast(e.message)
      },
    )
  }
  return (
    <div className={body}>
      <People
        onPick={open}
        starts={
          <RowGroup>
            {startsOf(store).map((s) => (
              <Row key={s.label} label={s.label} sub={s.sub} icon={s.icon} onClick={s.go} />
            ))}
          </RowGroup>
        }
      />
    </div>
  )
}

const NewGroup = () => {
  const session = useSession()
  const toast = useToast()
  const [name, setName] = useState("")
  const [picked, setPicked] = useState<ReadonlyArray<PersonWithStatus>>([])
  const [busy, setBusy] = useState(false)
  const toggle = (p: PersonWithStatus) =>
    setPicked((all) =>
      all.some((x) => x.person.id === p.person.id) ? all.filter((x) => x.person.id !== p.person.id) : [...all, p],
    )
  const make = (e: { preventDefault: () => void }) => {
    e.preventDefault()
    if (name.trim() === "" || busy) return
    setBusy(true)
    session
      .call("groups.create", {
        name: name.trim(),
        firstRoomName: "general",
        memberIds: picked.map((p) => p.person.id),
      })
      .then(
        (r) => {
          close()
          setUi({ newKind: "chat" })
          void navigate(groupHref(r.group.id))
          // People who don't let me add them: the invite link instead.
          if (r.skipped.length > 0)
            toast(t("group.skipped", { count: r.skipped.length }), {
              label: t("group.inviteLink"),
              onClick: () => openSheet({ _tag: "AddMembers", groupId: r.group.id }),
            })
        },
        (e: Error) => {
          setBusy(false)
          toast(e.message)
        },
      )
  }
  return (
    <form className={body} onSubmit={make}>
      <Field
        label={t("new.groupName")}
        value={name}
        onChange={setName}
        maxLength={80}
        hint={t("newp.groupHint")}
        autoComplete="off"
      />
      {picked.length === 0 ? null : (
        <div className="flex flex-wrap gap-1">
          {picked.map((p) => (
            <button
              key={p.person.id}
              type="button"
              aria-label={t("new.removeNamed", { name: shownName(p.person) })}
              className="inline-flex min-h-hit items-center gap-2 rounded-pill bg-field ps-1.5 pe-3 text-sub text-ink"
              onClick={() => toggle(p)}
            >
              <PersonAvatar person={p.person} size={28} />
              <span dir="auto">{shownName(p.person)}</span>
              <Icon name="close" size={16} />
            </button>
          ))}
        </div>
      )}
      <h3 className="m-0 px-1 pt-1 text-meta font-semibold text-muted">{t("newp.members")}</h3>
      <People picked={picked} onPick={toggle} />
      <div className="sticky bottom-0 bg-bg pt-2">
        <Button variant="main" type="submit" wide busy={busy} disabled={name.trim() === ""}>
          {t("new.createGroup")}
        </Button>
      </div>
    </form>
  )
}

export const NewDialog = () => {
  const { store } = useSessionState()
  const kind = useUi((u) => u.newKind)
  const group = kind === "group" && store.myServer.canCreateGroups
  const invite = kind === "invite"
  const back = () => setUi({ newKind: "chat" })
  const title = t(group ? "newGroup" : invite ? "invite.title" : "newChat")
  return (
    <Sheet
      open
      label={title}
      title={title}
      onCancel={() => setUi({ newOpen: false, newKind: "chat" })}
      {...(group || invite ? { onBack: back } : {})}
      sizeKey={group ? "group" : invite ? "invite" : "chat"}
      className="md:w-105"
    >
      {group ? <NewGroup /> : invite ? <InvitePage /> : <NewChat />}
    </Sheet>
  )
}
