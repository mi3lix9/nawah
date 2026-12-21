// The Contacts tab: my contacts, online first. A tap opens the chat; right click or a long press has Profile, Edit
// and Remove. Desktop: the sidebar's list pane; the phone and native: the whole tab.
import { presenceOf, shownName, statusWords } from "@nawah/client"
import type { PersonWithStatus } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { useMobile } from "../../app/mobile.ts"
import { conversationHref, navigate } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { ContextMenu, Icon, IconButton, useToast } from "../../ui/index.ts"
import { SearchField } from "../../ui/SearchField.tsx"
import { loadContactsList } from "../privacy/actions.ts"
import { PersonAvatar, useRowAvatar } from "./avatars.tsx"
import { TabHeader } from "./TabHeader.tsx"
import { TAB_CLEARANCE } from "./FloatingTabs.tsx"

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
        className="ctx-target outline-none"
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
        <button
          type="button"
          aria-label={name}
          onClick={message}
          className="side-row mx-2 flex w-[calc(100%-1rem)] items-center gap-3 rounded-lg px-2 py-1.5 text-start"
        >
          <PersonAvatar person={p.person} size={useRowAvatar()} dot={presenceOf(store, p)} />
          <span className="min-w-0 flex-1 leading-tight">
            <span dir="auto" className="row-title block truncate text-sm font-semibold">
              {name}
            </span>
            <span dir="auto" className="row-sub block truncate text-xs text-[var(--muted)]">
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
      <h3 className="px-4 pt-3 pb-1 text-xs font-medium text-[var(--muted)]">{`${title} · ${people.length}`}</h3>
      <ul className="flex flex-col gap-px">
        {people.map((p) => (
          <ContactRow key={p.person.id} p={p} />
        ))}
      </ul>
    </section>
  )

export const ContactsList = () => {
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
  const search = (
    <SearchField
      label={t("contacts.search")}
      value={query}
      onChange={setQuery}
      className={mobile ? "h-12 gap-3 ps-4 pe-2" : "min-w-0 flex-1"}
    />
  )
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {mobile ? (
        <TabHeader
          title={t("contacts.title")}
          action={
            <IconButton
              label={t("contacts.addPerson")}
              icon="userPlus"
              size={22}
              className="-me-2 h-11 w-11 rounded-full text-[var(--ink)]"
              onClick={addContact}
            />
          }
        >
          {search}
        </TabHeader>
      ) : (
        <header className="list-head flex h-14 shrink-0 items-center gap-2 px-3">
          <div className="flex min-w-0 flex-1">{search}</div>
        </header>
      )}
      <nav
        aria-label={t("contacts.title")}
        className="min-h-0 flex-1 overflow-y-auto pb-2"
        {...(process.env.ONE_PLATFORM === "android" ? { style: { paddingBottom: TAB_CLEARANCE } } : {})}
      >
        {shown.length === 0 ? (
          <div role="status" className="flex flex-col items-center px-8 py-14 text-center">
            {all.length === 0 ? (
              <span
                aria-hidden="true"
                className="mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]"
              >
                <Icon name="contacts" size={36} />
              </span>
            ) : null}
            <p className="text-[17px] font-semibold">{t(all.length === 0 ? "contacts.none" : "contacts.noMatch")}</p>
            {all.length === 0 ? (
              <>
                <p className="mt-1.5 max-w-72 text-sm leading-5 text-[var(--muted)]">{t("contacts.noneHint")}</p>
                <button
                  type="button"
                  onClick={addContact}
                  className="mt-5 inline-flex h-11 items-center gap-2 rounded-full bg-[var(--accent)] px-5 text-[15px] font-semibold text-[var(--accent-ink)] active:opacity-80"
                >
                  <Icon name="userPlus" size={18} />
                  {t("contacts.addPerson")}
                </button>
              </>
            ) : null}
          </div>
        ) : (
          <>
            <Section title={t("contacts.onlineNow")} people={online} />
            <Section title={t("contacts.title")} people={rest} />
          </>
        )}
      </nav>
      {mobile ? null : (
        <div className="shrink-0 py-1">
          <button
            type="button"
            onClick={addContact}
            className="side-row mx-2 flex w-[calc(100%-1rem)] items-center gap-3 rounded-lg px-2 py-1.5 text-start"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--rule)] bg-[var(--surface-2)] text-[var(--ink)]">
              <Icon name="userPlus" size={18} />
            </span>
            <span className="truncate text-sm font-semibold">{t("contacts.addPerson")}</span>
          </button>
        </div>
      )}
    </div>
  )
}
