// Port of apps/web/src/features/new/view.ts (+ its update and commands in apps/web/src/app): New Chat or Group,
// a popup over the current page (a native sheet on Android/iOS). Open while ui.newOpen; its tab is ui.newKind. The Bot
// tab opens New Bot (./NewBot.tsx) in its place.
import { channelsOn, can, homeGroup, isRoomName, presenceOf, roomNameInput, type Store, shownName } from "@nawah/client"
import type { PersonWithStatus } from "@nawah/contracts"
import { useRef, useState } from "react"
import { conversationHref, groupHref, navigate } from "../../app/nav.ts"
import { openNewBot, openSheet, setUi, type Sheet as SheetOf, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Avatar, Button, cn, Icon, IconButton, type IconName, SearchField, Sheet, useToast } from "../../ui/index.ts"

type Kind = "chat" | "group" | "bot"
type Open = Exclude<Kind, "bot">

const field =
  "h-10 w-full rounded-md border border-[var(--rule-strong)] bg-[var(--bg)] px-3 text-[15px] outline-none focus:border-[var(--accent)]"

/** What I may make on this server. */
const kindsOf = (store: Store): ReadonlyArray<Kind> => [
  "chat",
  ...(store.myServer.canCreateGroups ? (["group"] as const) : []),
  ...(store.myServer.canCreateBots ? (["bot"] as const) : []),
]
const TAB_WORDS = { chat: "home.chat", group: "title.group", bot: "who.bot" } as const
const TITLES = { chat: "newChat", group: "newGroup" } as const

/** The people I chatted with last, newest first: suggestions before anything is typed. */
export const recentPeople = (store: Store, max = 5): ReadonlyArray<PersonWithStatus> =>
  store.home
    .flatMap((r) =>
      r.type === "conversation" && r.conversation.kind === "chat" && r.members.people[0]
        ? [{ p: r.members.people[0], at: r.lastMessage?.createdAt ?? 0 }]
        : [],
    )
    .sort((a, b) => b.at - a.at)
    .slice(0, max)
    .map((x) => x.p)

export const NewDialog = () => {
  const { store } = useSessionState()
  const tabs = kindsOf(store)
  const asked = useUi((u) => u.newKind)
  const kind: Open = tabs.includes(asked) ? asked : "chat"
  const close = () => setUi({ newOpen: false })
  return (
    <Sheet label={t(TITLES[kind])} open onCancel={close}>
      <NewBody kind={kind} tabs={tabs} close={close} />
    </Sheet>
  )
}

const NewBody = ({ kind, tabs, close }: { kind: Open; tabs: ReadonlyArray<Kind>; close: () => void }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<ReadonlyArray<PersonWithStatus>>([])
  const [picked, setPicked] = useState<ReadonlyArray<PersonWithStatus>>([])
  const [groupName, setGroupName] = useState("")
  const [roomName, setRoomName] = useState("general")
  const [busy, setBusy] = useState(false)
  const failed = (e: Error) => {
    setBusy(false)
    toast(e.message)
  }

  // People search: 2+ characters, after a short pause; a late answer to an older query is dropped.
  const latest = useRef("")
  const changeQuery = (value: string) => {
    setQuery(value)
    const q = value.trim()
    latest.current = q
    if (q.length < 2) return setResults([])
    setTimeout(() => {
      if (latest.current !== q) return
      session
        .call("people.search", { query: q, limit: 20 })
        .then((people) => latest.current === q && setResults(people))
        .catch(failed)
    }, 150)
  }

  const changeKind = (k: Kind) => {
    if (k === "bot") return openNewBot()
    setUi({ newKind: k })
    setPicked([])
  }

  const togglePick = (p: PersonWithStatus) => {
    if (kind === "chat") {
      session
        .call("chats.open", { personId: p.person.id })
        .then((c) => {
          close()
          void navigate(conversationHref(c.id))
        })
        .catch(failed)
      return
    }
    setPicked((list) =>
      list.some((x) => x.person.id === p.person.id) ? list.filter((x) => x.person.id !== p.person.id) : [...list, p],
    )
  }

  const submitGroup = (e: { preventDefault: () => void }) => {
    e.preventDefault()
    const name = groupName.trim()
    if (name === "" || busy) return
    setBusy(true)
    session
      .call("groups.create", {
        name,
        firstRoomName: isRoomName(roomName) ? roomName.trim() : "general",
        memberIds: picked.map((p) => p.person.id),
      })
      .then((r) => {
        close()
        void navigate(groupHref(r.group.id))
        // People whose "Groups" rule keeps me out: offer the invite link instead.
        if (r.skipped.length > 0)
          toast(t("group.skipped", { count: r.skipped.length }), {
            label: t("group.inviteLink"),
            onClick: () => openSheet({ _tag: "AddMembers", groupId: r.group.id }),
          })
      })
      .catch(failed)
  }

  const typing = query.trim() !== ""
  const people = typing ? results : recentPeople(store)
  const peoplePicker = (
    <div className="flex flex-col gap-3">
      {picked.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {picked.map((p) => (
            <button
              key={p.person.id}
              type="button"
              aria-label={t("new.removeNamed", { name: shownName(p.person) })}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent-soft)] py-1 ps-1 pe-2 text-sm"
              onClick={() => togglePick(p)}
            >
              <Avatar name={p.person.displayName} color={p.person.avatarColor} size={22} />
              <span dir="auto">{shownName(p.person)}</span>
              <Icon name="close" size={12} />
            </button>
          ))}
        </div>
      ) : null}
      <SearchField
        // Finding someone is all a Chat asks for; a Group starts at its name.
        // oxlint-disable-next-line jsx-a11y/no-autofocus
        autoFocus={kind === "chat"}
        label={t("new.searchPeople")}
        placeholder={t("new.searchPlaceholder")}
        value={query}
        onChange={changeQuery}
      />
      {!typing && people.length > 0 ? (
        <h3 className="-mb-2 px-2 text-xs font-medium text-[var(--muted)]">{t("recentPeople")}</h3>
      ) : null}
      {!typing && people.length === 0 ? null : (
        <ul aria-label={typing ? t("new.people") : t("recentPeople")} className="flex flex-col">
          {people.map((p) => {
            const on = picked.some((x) => x.person.id === p.person.id)
            return (
              <li key={p.person.id}>
                <button
                  type="button"
                  aria-pressed={kind === "group" ? on : undefined}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-md px-2 py-2 text-start hover:bg-[var(--hover)]",
                    on && "bg-[var(--selected)]",
                  )}
                  onClick={() => togglePick(p)}
                >
                  <Avatar
                    name={p.person.displayName}
                    color={p.person.avatarColor}
                    size={36}
                    dot={presenceOf(store, p)}
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">
                      <bdi>{shownName(p.person)}</bdi>
                    </span>
                    <span className="truncate text-sub text-muted">
                      <bdi dir="ltr">@{p.person.handle}</bdi>
                    </span>
                  </span>
                  {on ? <Icon name="check" size={16} /> : null}
                </button>
              </li>
            )
          })}
          {query.trim().length >= 2 && results.length === 0 ? (
            <li className="px-2 py-3 text-sm text-[var(--muted)]">{t("new.noOne")}</li>
          ) : null}
        </ul>
      )}
    </div>
  )

  const home = homeGroup(store)
  // Above the people: a room or an invite in a workspace, and Channels while the server has them.
  const starts: ReadonlyArray<{ readonly sheet: SheetOf; readonly label: string; readonly icon: IconName }> = [
    ...(home && can(home.myPermissions, "ManageRooms")
      ? [{ sheet: { _tag: "AddRoom", groupId: home.group.id }, label: t("newRoom"), icon: "hash" } as const]
      : []),
    ...(home && can(home.myPermissions, "CreateInvites")
      ? [{ sheet: { _tag: "AddMembers", groupId: home.group.id }, label: t("group.invite"), icon: "userPlus" } as const]
      : []),
    ...(channelsOn(store)
      ? ([
          { sheet: { _tag: "NewChannel" }, label: t("channel.new"), icon: "megaphone" },
          { sheet: { _tag: "FindChannel" }, label: t("channel.find"), icon: "search" },
        ] as const)
      : []),
  ]
  return (
    <div className="flex flex-col gap-4 p-5">
      <header className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">{t(TITLES[kind])}</h2>
        <IconButton label={t("common.close")} icon="close" onClick={close} />
      </header>
      {tabs.length > 1 ? (
        <div role="tablist" aria-label={t("new.what")} className="flex gap-1 rounded-lg bg-[var(--surface-2)] p-1">
          {tabs.map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={kind === k}
              className={cn(
                "flex-1 rounded-md py-1.5 text-sm",
                kind === k ? "bg-[var(--bg)] font-semibold shadow-sm" : "text-[var(--ink-2)]",
              )}
              onClick={() => changeKind(k)}
            >
              {t(TAB_WORDS[k])}
            </button>
          ))}
        </div>
      ) : null}
      {kind === "chat" ? (
        <div role="tabpanel">
          {starts.length > 0 ? (
            <div className={cn("mb-3 grid gap-2", starts.length > 1 && "grid-cols-2")}>
              {starts.map(({ sheet, label, icon }) => (
                <button
                  key={sheet._tag}
                  type="button"
                  data-new-channel={sheet._tag}
                  className="flex h-10 items-center justify-center gap-2 rounded-lg border border-[var(--rule)] text-sm font-medium hover:bg-[var(--hover)]"
                  onClick={() => {
                    close()
                    openSheet(sheet)
                  }}
                >
                  <Icon name={icon} size={16} />
                  {label}
                </button>
              ))}
            </div>
          ) : null}
          <p className="mb-3 text-sm text-[var(--muted)]">{t("new.chatHint")}</p>
          {peoplePicker}
        </div>
      ) : (
        <form role="tabpanel" className="flex flex-col gap-3" onSubmit={submitGroup}>
          <p className="text-sm text-[var(--muted)]">{t("groupAbout")}</p>
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t("new.groupName")}
            <input
              maxLength={80}
              dir="auto"
              className={field}
              value={groupName}
              onChange={(e) => setGroupName(e.currentTarget.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t("new.firstRoom")}
            <input
              aria-label={t("new.firstRoom")}
              placeholder="general"
              maxLength={40}
              className={field}
              value={roomName}
              onChange={(e) => setRoomName(roomNameInput(e.currentTarget.value))}
            />
          </label>
          <p className="text-sm font-medium">{t("peopleOptional")}</p>
          {peoplePicker}
          <Button variant="primary" type="submit" disabled={groupName.trim() === "" || busy}>
            {t("new.createGroup")}
          </Button>
        </form>
      )}
    </div>
  )
}
