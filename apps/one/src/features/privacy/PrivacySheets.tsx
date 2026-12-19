// Port of apps/web/src/features/privacy/view.ts (dialogs): Add / Edit contact, Remove contact, Block / Unblock, and
// the person picker. Bodies only: SheetHost frames them, drawn the same on every platform.
import { isContact, personById, pickerPeople, privacyRule, shownName, withExceptions } from "@nawah/client"
import type { PersonWithStatus } from "@nawah/contracts"
import { useEffect, useState } from "react"
import { openSheet, type Sheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, cn, Icon, Input, SearchField, useToast } from "../../ui/index.ts"
import { Confirm, useConfirm } from "../group/sheets.tsx"
import { PersonAvatar } from "../shell/avatars.tsx"
import { addContacts, block, removeContact, saveContact, saveRule, unblock } from "./actions.ts"

type Of<T extends Sheet["_tag"]> = Extract<Sheet, { _tag: T }>
const close = () => openSheet(null)

export const editContactTitle = (personId: string, store: Parameters<typeof isContact>[0]) =>
  t(isContact(store, personId) ? "contacts.edit" : "contacts.add")

export const pickerTitle = (s: Of<"PickPeople">) =>
  s.target === "allow"
    ? t("privacy.alwaysAllow")
    : s.target === "deny"
      ? t("privacy.neverAllow")
      : s.target === "block"
        ? t("blocked.add")
        : t("contacts.addPerson")

export const EditContactSheet = ({ s }: { s: Of<"EditContact"> }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const p = personById(store, s.personId)
  // Fixed when the sheet opens: saving makes them a contact, which mustn't flip the button mid-save.
  const [adding] = useState(() => !isContact(store, s.personId))
  const [name, setName] = useState(p?.person.contact?.name ?? p?.person.displayName ?? "")
  const [busy, setBusy] = useState(false)
  if (!p) return <p className="p-6 text-center text-sm text-[var(--muted)]">{t("profile.gone")}</p>
  const submit = () => {
    if (busy) return
    const n = name.trim()
    setBusy(true)
    saveContact(session, s.personId, n === "" || n === p.person.displayName ? null : n, adding)
      .then(
        () => {
          close()
          if (adding) toast(t("contacts.added", { name: n || p.person.displayName }))
        },
        (e: Error) => toast(e.message),
      )
      .finally(() => setBusy(false))
  }
  return (
    <form
      className="flex flex-col gap-4 p-5"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <div className="flex items-center gap-3">
        <PersonAvatar person={p.person} size={44} />
        <div className="min-w-0">
          <p dir="auto" className="truncate text-[15px] font-medium">
            {p.person.displayName}
          </p>
          <p dir="ltr" className="truncate text-start text-xs text-[var(--muted)]">{`@${p.person.handle}`}</p>
        </div>
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t("contacts.name")}
        <Input
          maxLength={60}
          dir="auto"
          placeholder={p.person.displayName}
          autoFocus
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          className="font-normal"
        />
        <span className="text-xs font-normal text-[var(--muted)]">{t("contacts.nameHint")}</span>
      </label>
      <div className="flex items-center justify-end gap-2">
        {adding ? null : (
          <Button
            variant="ghost"
            className="me-auto text-[var(--danger)]! hover:text-[var(--danger)]!"
            onClick={() => openSheet({ _tag: "ConfirmRemoveContact", personId: s.personId, name: shownName(p.person) })}
          >
            {t("contacts.remove")}
          </Button>
        )}
        <Button variant="ghost" onClick={close}>
          {t("common.cancel")}
        </Button>
        <Button variant="primary" type="submit" disabled={busy}>
          {t(adding ? "contacts.add" : "common.save")}
        </Button>
      </div>
    </form>
  )
}

export const ConfirmRemoveContactSheet = ({ s }: { s: Of<"ConfirmRemoveContact"> }) => {
  const session = useSession()
  const toast = useToast()
  const { busy, run } = useConfirm(() =>
    removeContact(session, s.personId).then(() => toast(t("contacts.removed", { name: s.name }))),
  )
  return <Confirm body={t("contacts.removeBody")} action={t("contacts.remove")} busy={busy} onConfirm={run} />
}

export const ConfirmBlockSheet = ({ s }: { s: Of<"ConfirmBlock"> }) => {
  const session = useSession()
  const toast = useToast()
  const { busy, run } = useConfirm(() =>
    (s.block ? block(session, [s.personId]) : unblock(session, s.personId)).then(() =>
      toast(t(s.block ? "blocked.blocked" : "blocked.unblocked", { name: s.name })),
    ),
  )
  return (
    <Confirm
      body={t(s.block ? "blocked.blockBody" : "blocked.unblockBody", { name: s.name })}
      action={t(s.block ? "blocked.block" : "blocked.unblock")}
      busy={busy}
      onConfirm={run}
    />
  )
}

/** A person picker: search, my Contacts then other people, ticks, and one button that adds them all. */
export const PeoplePickerSheet = ({ s }: { s: Of<"PickPeople"> }) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const [query, setQuery] = useState("")
  const [found, setFound] = useState<ReadonlyArray<PersonWithStatus>>([])
  const [picked, setPicked] = useState<ReadonlyArray<string>>([])
  const [busy, setBusy] = useState(false)
  // Beyond the people I know: `people.search` after a short pause.
  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) return setFound([])
    let live = true
    const id = setTimeout(
      () =>
        void session
          .call("people.search", { query: q, limit: 20 })
          .then((people) => live && setFound(people))
          .catch(() => {}),
      250,
    )
    return () => {
      live = false
      clearTimeout(id)
    }
  }, [query, session])
  const skip = new Set<string>(
    s.target === "block"
      ? store.blocked.map((p) => p.person.id)
      : s.target === "contact"
        ? store.contacts.map((p) => p.person.id)
        : s.key
          ? privacyRule(store, s.key)[s.target]
          : [],
  )
  const people = pickerPeople(store, query, found).filter(
    (p) => !skip.has(p.person.id) && !(s.target === "contact" && p.person.contact),
  )
  const contacts = people.filter((p) => isContact(store, p.person.id))
  const others = people.filter((p) => !isContact(store, p.person.id))
  const toggle = (id: string) => setPicked((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]))
  const submit = () => {
    if (busy || picked.length === 0) return
    setBusy(true)
    const one = picked.length === 1 ? people.find((p) => p.person.id === picked[0]) : undefined
    const work =
      s.target === "contact"
        ? addContacts(session, picked)
        : s.target === "block"
          ? block(session, picked).then(() => one && toast(t("blocked.blocked", { name: shownName(one.person) })))
          : s.key
            ? saveRule(session, s.key, withExceptions(privacyRule(store, s.key), s.target, picked))
            : Promise.resolve()
    void work.then(close, (e: Error) => toast(e.message)).finally(() => setBusy(false))
  }
  const group = (title: string, list: ReadonlyArray<PersonWithStatus>) =>
    list.length === 0 ? null : (
      <li key={title}>
        <p className="px-2 pt-2 pb-1 text-xs font-medium text-[var(--muted)]">{title}</p>
        <ul>
          {list.map((p) => {
            const on = picked.includes(p.person.id)
            return (
              <li key={p.person.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  aria-label={`${shownName(p.person)} @${p.person.handle}`}
                  className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-start transition-colors hover:bg-[var(--hover)]"
                  onClick={() => toggle(p.person.id)}
                >
                  <PersonAvatar person={p.person} size={36} />
                  <span className="min-w-0 flex-1">
                    <span dir="auto" className="block truncate text-[15px]">
                      {shownName(p.person)}
                    </span>
                    <span dir="ltr" className="block truncate text-start text-xs text-[var(--muted)]">
                      {`@${p.person.handle}`}
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors duration-150",
                      on
                        ? s.target === "block"
                          ? "bg-[var(--danger)] text-white"
                          : "bg-[var(--accent)] text-[var(--accent-ink)]"
                        : "border border-[var(--rule-strong)]",
                    )}
                  >
                    {on ? <Icon name="check" size={13} /> : null}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </li>
    )
  const count = picked.length
  return (
    <div className="flex min-h-0 flex-col gap-3 p-5 pt-3">
      <SearchField label={t("picker.search")} value={query} onChange={setQuery} className="h-10" autoFocus />
      {people.length === 0 ? (
        <p role="status" className="py-8 text-center text-sm text-[var(--muted)]">
          {t("picker.none")}
        </p>
      ) : (
        <ul aria-label={pickerTitle(s)} className="-mx-2 max-h-[min(50vh,420px)] overflow-y-auto">
          {group(t("picker.contacts"), contacts)}
          {group(t("picker.others"), others)}
        </ul>
      )}
      {query.trim().length < 2 ? (
        <p className="text-center text-xs text-[var(--muted)]">{t("picker.typeMore")}</p>
      ) : null}
      <Button variant={s.target === "block" ? "danger" : "primary"} disabled={count === 0 || busy} onClick={submit}>
        {count === 0
          ? t(s.target === "block" ? "blocked.block" : "privacy.addPeople")
          : t(s.target === "block" ? "picker.block" : "picker.add", { count })}
      </Button>
    </div>
  )
}
