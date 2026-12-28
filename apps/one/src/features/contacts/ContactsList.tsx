// The Contacts tab: everyone I added, those online first. A tap opens the chat; the row's menu has the rest, and so does the
// person's profile.
import { presenceOf, shownName, statusWords } from "@nawah/client"
import type { PersonWithStatus } from "@nawah/contracts"
import * as UI from "one/ui"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { navigate, personHref, settingsHref, useAppRoute } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { reducedMotion } from "../../motion/index.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import {
  Button,
  cn,
  ContextMenu,
  Empty,
  Failed,
  Icon,
  IconButton,
  Menu,
  type MenuItem,
  Note,
  PageList,
  press,
  Row,
  RowGroup,
  SearchPill,
  SkeletonRows,
} from "../../ui/index.ts"
import { loadBlockedList, loadContactsList } from "../privacy/actions.ts"
import { MyPhotoButton } from "../settings/AccountSheet.tsx"
import { PersonAvatar, useRowAvatar } from "../shell/avatars.tsx"
import { useListTopBy } from "../shell/listTop.ts"
import { rowLook } from "../shell/rowLook.ts"
import { TabHeader } from "../shell/TabHeader.tsx"
import { usePersonActions } from "./actions.ts"
import { contactRows, contactsNamed, type ContactRow } from "./rows.ts"
import { UnderTabs } from "../shell/UnderTabs.tsx"

const addPerson = (query?: string) => openSheet({ _tag: "AddPerson", ...(query ? { query } : {}) })

/** Which person the page beside the list is about: their profile, or our chat. */
const useOpenPerson = () => {
  const route = useAppRoute()
  const { store } = useSessionState()
  if (route._tag === "Person") return route.personId
  if (route._tag !== "Conversation") return null
  const view = store.conversations[route.conversationId]
  return view?.conversation.kind === "chat" ? (view.members.people[0]?.person.id ?? null) : null
}

const Person = ({ p, open, offline }: { p: PersonWithStatus; open: boolean; offline: boolean }) => {
  const { store } = useSessionState()
  const act = usePersonActions()
  const [menu, setMenu] = useState(false)
  const size = useRowAvatar()
  const name = shownName(p.person)
  const title = { lead: <PersonAvatar person={p.person} size={28} />, name: shownName(p.person) }
  const items: ReadonlyArray<MenuItem> = [
    { value: "message", label: t("prof.message"), icon: "chat" },
    { value: "profile", label: t("profile.title"), icon: "user" },
    { value: "name", label: t("con.changeName"), icon: "edit" },
    { value: "remove", label: t("con.remove"), icon: "trash", danger: true, separated: true },
    { value: "block", label: t("con.block"), icon: "ban", danger: true },
  ]
  const pick = (v: string) => {
    switch (v) {
      case "message":
        return void act.message(p.person.id)
      case "profile":
        return void navigate(personHref(p.person.id))
      case "name":
        return openSheet({ _tag: "EditContact", personId: p.person.id })
      case "remove":
        return act.remove(p.person)
      case "block":
        return openSheet({ _tag: "ConfirmBlock", personId: p.person.id, name, block: true })
    }
  }
  const label = t("con.menu", { name: iso(name) })
  return (
    <div className="group/row relative">
      <ContextMenu label={label} title={title} items={items} onPick={pick}>
        <button
          type="button"
          data-contact={p.person.id}
          aria-current={open ? "page" : undefined}
          className={rowLook}
          onClick={() => void act.message(p.person.id)}
        >
          <PersonAvatar person={p.person} size={size} dot={offline ? null : presenceOf(store, p)} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span dir="auto" className="w-full truncate text-name leading-snug font-medium">
              {name}
            </span>
            <span dir="auto" className="w-full truncate text-sub leading-snug text-muted">
              {offline ? iso(`@${p.person.handle}`) : statusWords(store, p, Date.now())}
            </span>
          </span>
        </button>
      </ContextMenu>
      {/* A finger has the long press, and the same actions on the profile. */}
      <span
        className={cn(
          "absolute end-3 top-1/2 -mt-5.5 flex rounded-pill bg-bg shadow-(--shadow)",
          menu
            ? ""
            : "pointer-events-none opacity-0 focus-within:pointer-events-auto focus-within:opacity-100 [@media(hover:hover)]:group-hover/row:pointer-events-auto [@media(hover:hover)]:group-hover/row:opacity-100",
        )}
      >
        <Menu
          label={label}
          title={title}
          items={items}
          onPick={pick}
          open={menu}
          onOpenChange={setMenu}
          trigger={<IconButton label={label} icon="more" />}
        />
      </span>
    </div>
  )
}

const Heading = ({ children }: { children: ReactNode }) => (
  <h2 className="m-0 px-4 pt-4 pb-1 text-meta font-semibold text-muted">{children}</h2>
)

const headingWords = { online: "contacts.onlineNow", others: "con.others", all: "contacts.title" } as const

export const ContactsList = () => {
  const session = useSession()
  const { store, connection } = useSessionState()
  const offline = connection === "offline"
  const [query, setQuery] = useState("")
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading")
  const [tries, setTries] = useState(0)
  const list = useRef<UI.VirtualListHandle>(null)
  useListTopBy("contacts", () => void list.current?.scrollTo({ y: 0, animated: !reducedMotion() }))
  useEffect(() => {
    let live = true
    setState("loading")
    loadContactsList(session).then(
      () => live && setState("ready"),
      () => live && setState("failed"),
    )
    loadBlockedList(session).catch(() => {})
    return () => {
      live = false
    }
  }, [session, tries, offline])
  const all = store.contacts
  const searching = query.trim() !== ""
  const rows = useMemo(
    () =>
      contactRows(
        contactsNamed(all, query),
        offline ? null : (p) => ["online", "dnd"].includes(presenceOf(store, p) ?? ""),
      ),
    [all, query, offline, store],
  )
  const openPerson = useOpenPerson()

  const top = (
    <div className="flex flex-col">
      {offline ? <Note className="mx-2 mb-2">{t("con.offline")}</Note> : null}
      {searching ? null : (
        <button type="button" className={rowLook} onClick={() => addPerson()}>
          <span
            className={cn(
              "flex h-photo w-photo shrink-0 items-center justify-center rounded-pill bg-accent-soft text-accent-text",
              press,
            )}
          >
            <Icon name="userPlus" size={22} />
          </span>
          <span className="text-name font-semibold text-accent-text">{t("con.add")}</span>
        </button>
      )}
    </div>
  )
  const bottom = (
    <div className="px-2 pt-3 pb-4">
      {searching ? (
        <>
          {rows.length === 0 ? (
            <p role="status" className="m-0 px-4 py-8 text-center text-sub text-balance text-muted">
              {t("con.nobody")}
            </p>
          ) : null}
          <RowGroup>
            <Row icon="userPlus" label={t("con.lookServer")} onClick={() => addPerson(query.trim())} />
          </RowGroup>
        </>
      ) : (
        <RowGroup>
          <Row
            icon="ban"
            label={t("con.blocked")}
            value={String(store.blocked.length)}
            href={settingsHref("blocked")}
          />
        </RowGroup>
      )}
    </div>
  )
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TabHeader
        title={t("contacts.title")}
        lead={<MyPhotoButton />}
        action={<IconButton label={t("con.add")} icon="userPlus" className="text-ink" onClick={() => addPerson()} />}
      >
        <SearchPill label={t("contacts.search")} value={query} onChange={setQuery} className="flex-1" />
      </TabHeader>
      <nav aria-label={t("contacts.title")} className="flex min-h-0 flex-1 flex-col">
        {all.length === 0 && state === "loading" ? (
          <SkeletonRows rows={7} photo label={t("con.loading")} />
        ) : all.length === 0 && state === "failed" ? (
          <Failed title={t("con.failed")} onRetry={() => setTries((n) => n + 1)} />
        ) : all.length === 0 && !searching ? (
          <Empty
            icon="contacts"
            title={t("con.addKnown")}
            text={t("con.addKnownText")}
            action={
              <>
                <Button variant="main" onClick={() => addPerson()}>
                  {t("con.add")}
                </Button>
                <Button onClick={() => openSheet({ _tag: "MyInvite" })}>{t("con.someone")}</Button>
              </>
            }
          />
        ) : (
          <PageList
            ref={list}
            items={rows}
            itemKey={(r: ContactRow) => r.key}
            renderItem={(r: ContactRow) =>
              r._tag === "heading" ? (
                <Heading>{t(headingWords[r.key])}</Heading>
              ) : (
                <Person p={r.p} open={openPerson === r.p.person.id} offline={offline} />
              )
            }
            estimatedRowHeight={66}
            overscan={6}
            initialRowCount={16}
            header={top}
            end={
              <>
                {bottom}
                <UnderTabs />
              </>
            }
            keyboardDismissMode="on-drag"
          />
        )}
      </nav>
    </div>
  )
}
