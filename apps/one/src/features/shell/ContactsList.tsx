// The Contacts tab: my contacts, online first. A tap opens the chat; right click or a long press has Profile, Edit
// and Remove. Desktop: the sidebar's list pane; the phone and native: the whole tab.
import { presenceOf, shownName, statusWords } from "@nawah/client"
import type { PersonWithStatus } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { useMobile } from "../../app/layout.ts"
import { conversationHref, navigate } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, ContextMenu, Empty, IconButton, SearchPill, useToast, KeepLive } from "../../ui/index.ts"
import { loadContactsList } from "../privacy/actions.ts"
import { PersonAvatar, useRowAvatar } from "./avatars.tsx"
import { useListTop } from "./listTop.ts"
import { rowLook } from "./rowLook.ts"
import { TabHeader } from "./TabHeader.tsx"

const addContact = () => openSheet({ _tag: "PickPeople", target: "contact", key: null })

/** Online now: here, or here but busy. */
const isOnline = (p: ReturnType<typeof presenceOf>) => p === "online" || p === "dnd"

const ContactRow = ({ p }: { p: PersonWithStatus }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const name = shownName(p.person)
  const message = () =>
    void session.call("chats.open", { personId: p.person.id }).then(
      (c) => navigate(conversationHref(c.id)),
      (e: Error) => toast(e.message),
    )
  return (
    <li>
      <ContextMenu
        label={t("ctx.contact")}
        className="outline-none"
        items={[
          { value: "message", label: t("contacts.message"), icon: "chat" },
          { value: "profile", label: t("mySettings.profile"), icon: "user" },
          { value: "edit", label: t("contacts.edit"), icon: "edit" },
          { value: "remove", label: t("contacts.remove"), icon: "trash", danger: true, separated: true },
        ]}
        onPick={(v) =>
          v === "message"
            ? message()
            : v === "profile"
              ? openSheet({ _tag: "Profile", id: p.person.id })
              : v === "edit"
                ? openSheet({ _tag: "EditContact", personId: p.person.id })
                : openSheet({ _tag: "ConfirmRemoveContact", personId: p.person.id, name })
        }
      >
        <button type="button" aria-label={name} onClick={message} className={rowLook}>
          <PersonAvatar person={p.person} size={useRowAvatar()} dot={presenceOf(store, p)} />
          <span className="min-w-0 flex-1 leading-tight">
            <span dir="auto" className="block truncate text-name font-medium">
              {name}
            </span>
            <span dir="auto" className="block truncate text-sub text-muted">
              {statusWords(store, p, Date.now())}
            </span>
          </span>
        </button>
      </ContextMenu>
    </li>
  )
}

const Section = ({ title, people }: { title: string; people: ReadonlyArray<PersonWithStatus> }) =>
  people.length === 0 ? null : (
    <section aria-label={title}>
      <h3 className="m-0 px-4 pt-3 pb-1 text-meta font-semibold text-muted">{`${title} · ${people.length}`}</h3>
      <ul className="m-0 flex list-none flex-col p-0">
        {people.map((p) => (
          <ContactRow key={p.person.id} p={p} />
        ))}
      </ul>
    </section>
  )

export const ContactsList = () => {
  const top = useListTop("contacts")
  const session = useSession()
  const { store } = useSessionState()
  const mobile = useMobile()
  const [query, setQuery] = useState("")
  useEffect(() => void loadContactsList(session).catch(() => {}), [session])
  const q = query.trim().toLowerCase().replace(/^@/, "")
  const all = store.contacts
  const shown = all.filter(
    (p) =>
      q === "" ||
      shownName(p.person).toLowerCase().includes(q) ||
      p.person.displayName.toLowerCase().includes(q) ||
      p.person.handle.toLowerCase().includes(q),
  )
  const online = shown.filter((p) => isOnline(presenceOf(store, p)))
  const rest = shown.filter((p) => !isOnline(presenceOf(store, p)))
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TabHeader
        title={t("contacts.title")}
        action={
          <IconButton label={t("contacts.addPerson")} icon="userPlus" className="-me-1 text-ink" onClick={addContact} />
        }
      >
        <SearchPill label={t("contacts.search")} value={query} onChange={setQuery} className="flex-1" />
      </TabHeader>
      <nav ref={top} aria-label={t("contacts.title")} className="min-h-0 flex-1 overflow-y-auto pb-2">
        <KeepLive />
        {shown.length === 0 ? (
          <div role="status" className="flex min-h-full flex-col">
            {all.length === 0 ? (
              <Empty
                icon="contacts"
                title={t("contacts.none")}
                text={t("contacts.noneHint")}
                action={
                  <Button variant="main" onClick={addContact}>
                    {t("contacts.addPerson")}
                  </Button>
                }
              />
            ) : (
              <Empty icon="search" title={t("contacts.noMatch")} />
            )}
          </div>
        ) : (
          <>
            <Section title={t("contacts.onlineNow")} people={online} />
            <Section title={t("contacts.title")} people={rest} />
          </>
        )}
      </nav>
    </div>
  )
}
