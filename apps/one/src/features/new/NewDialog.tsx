// Port of apps/web/src/features/new/view.ts (+ its update and commands in apps/web/src/app): New Chat,
// a popup over the current page. Open while ui.newOpen. Its Group and Bot tabs open those sheets in its place.
import { channelsOn, can, homeGroup, presenceOf, type Store, shownName } from "@nawah/client"
import type { PersonWithStatus } from "@nawah/contracts"
import { useRef, useState } from "react"
import { conversationHref, navigate } from "../../app/nav.ts"
import { openNewBot, openSheet, setUi, type Sheet as SheetOf } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { recentPeople } from "./recent.ts"
import { Avatar, cn, Icon, IconButton, type IconName, SearchField, Sheet, useToast } from "../../ui/index.ts"

type Kind = "chat" | "group" | "bot"

/** What I may make on this server. */
const kindsOf = (store: Store): ReadonlyArray<Kind> => [
  "chat",
  ...(store.myServer.canCreateGroups ? (["group"] as const) : []),
  ...(store.myServer.canCreateBots ? (["bot"] as const) : []),
]
const TAB_WORDS = { chat: "home.chat", group: "title.group", bot: "who.bot" } as const

export const NewDialog = () => {
  const { store } = useSessionState()
  const tabs = kindsOf(store)
  const close = () => setUi({ newOpen: false })
  return (
    <Sheet label={t("newChat")} open onCancel={close}>
      <NewBody tabs={tabs} close={close} />
    </Sheet>
  )
}

const NewBody = ({ tabs, close }: { tabs: ReadonlyArray<Kind>; close: () => void }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<ReadonlyArray<PersonWithStatus>>([])
  const failed = (e: Error) => toast(e.message)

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

  /** A Group and a Bot have sheets of their own. */
  const changeKind = (k: Kind) => {
    if (k === "bot") return openNewBot()
    if (k === "chat") return
    close()
    openSheet({ _tag: "NewGroup" })
  }

  const openChat = (p: PersonWithStatus) =>
    session
      .call("chats.open", { personId: p.person.id })
      .then((c) => {
        close()
        void navigate(conversationHref(c.id))
      })
      .catch(failed)

  const typing = query.trim() !== ""
  const people = typing ? results : recentPeople(store)
  const peoplePicker = (
    <div className="flex flex-col gap-3">
      <SearchField
        // Finding someone is all a Chat asks for.
        // oxlint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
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
            return (
              <li key={p.person.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-start hover:bg-[var(--hover)]"
                  onClick={() => void openChat(p)}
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
        <h2 className="text-lg font-semibold">{t("newChat")}</h2>
        <IconButton label={t("common.close")} icon="close" onClick={close} />
      </header>
      {tabs.length > 1 ? (
        <div role="tablist" aria-label={t("new.what")} className="flex gap-1 rounded-lg bg-[var(--surface-2)] p-1">
          {tabs.map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={k === "chat"}
              className={cn(
                "flex-1 rounded-md py-1.5 text-sm",
                k === "chat" ? "bg-[var(--bg)] font-semibold shadow-sm" : "text-[var(--ink-2)]",
              )}
              onClick={() => changeKind(k)}
            >
              {t(TAB_WORDS[k])}
            </button>
          ))}
        </div>
      ) : null}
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
    </div>
  )
}
