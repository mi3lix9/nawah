// Sheets about people: my name for a contact, removing one, blocking and unblocking, and picking several.
import { isContact, personById, pickerPeople, privacyRule, shownName, withExceptions } from "@nawah/client"
import type { PersonWithStatus } from "@nawah/contracts"
import * as UI from "one/ui"
import { useEffect, useMemo, useState } from "react"
import { openSheet, type Sheet as Asked } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Button, Confirm, Empty, Field, Row, RowGroup, SearchPill, Sheet, useToast } from "../../ui/index.ts"
import { useOffline } from "../settings/pieces.tsx"
import { markSaved } from "../settings/save.ts"
import { PersonAvatar } from "../shell/avatars.tsx"
import { addContacts, block, removeContact, saveContact, saveRule, unblock } from "./actions.ts"

type Of<T extends Asked["_tag"]> = Extract<Asked, { _tag: T }>
interface Open<T extends Asked["_tag"]> {
  readonly open: boolean
  readonly onClose: () => void
  readonly s: Of<T>
}

/** Add to contacts, or my name for someone who is one. */
export const EditContact = ({ open, onClose, s }: Open<"EditContact">) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const offline = useOffline()
  const p = personById(store, s.personId)
  // Fixed as the sheet opens: saving makes them a contact, which mustn't change the button meanwhile.
  const [adding] = useState(() => !isContact(store, s.personId))
  const [name, setName] = useState(p?.person.contact?.name ?? p?.person.displayName ?? "")
  const [busy, setBusy] = useState(false)
  const title = t(adding ? "contacts.add" : "contacts.edit")
  const save = () => {
    if (busy || offline || !p) return
    const own = p.person.displayName
    const n = name.trim()
    setBusy(true)
    saveContact(session, s.personId, n === "" || n === own ? null : n, adding)
      .then(
        () => {
          onClose()
          if (adding) toast(t("contacts.added", { name: iso(n || own) }))
        },
        (e: Error) => toast(e.message),
      )
      .finally(() => setBusy(false))
  }
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={title}
      title={title}
      className="md:max-w-110"
      foot={
        p ? (
          <Button variant="main" wide busy={busy} disabled={offline} onClick={save}>
            {t(adding ? "contacts.add" : "common.save")}
          </Button>
        ) : null
      }
    >
      {p ? (
        <form
          className="flex flex-col gap-3 px-3 pb-2"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <div className="flex items-center gap-3">
            <PersonAvatar person={p.person} size={48} />
            <div className="min-w-0">
              <p dir="auto" className="m-0 text-name font-semibold wrap-anywhere">
                {p.person.displayName}
              </p>
              <bdi dir="ltr" className="text-sub text-muted">
                @{p.person.handle}
              </bdi>
            </div>
          </div>
          <Field
            label={t("contacts.name")}
            value={name}
            maxLength={60}
            placeholder={p.person.displayName}
            data-autofocus=""
            onChange={setName}
            hint={t("contacts.nameHint")}
          />
          {adding ? null : (
            <RowGroup className="bg-field">
              <Row
                icon="trash"
                tone="danger"
                label={t("contacts.remove")}
                flat
                disabled={offline}
                onClick={() =>
                  openSheet({ _tag: "ConfirmRemoveContact", personId: s.personId, name: shownName(p.person) })
                }
              />
            </RowGroup>
          )}
        </form>
      ) : (
        <Empty icon="user" title={t("profile.gone")} />
      )}
    </Sheet>
  )
}

export const ConfirmRemoveContact = ({ open, onClose, s }: Open<"ConfirmRemoveContact">) => {
  const session = useSession()
  const toast = useToast()
  return (
    <Confirm
      open={open}
      onClose={onClose}
      title={t("contacts.removeName", { name: iso(s.name) })}
      text={t("contacts.removeBody")}
      action={t("contacts.remove")}
      onConfirm={() =>
        void removeContact(session, s.personId).then(
          () => toast(t("contacts.removed", { name: iso(s.name) })),
          (e: Error) => toast(e.message),
        )
      }
    />
  )
}

export const ConfirmBlock = ({ open, onClose, s }: Open<"ConfirmBlock">) => {
  const session = useSession()
  const toast = useToast()
  return (
    <Confirm
      open={open}
      onClose={onClose}
      title={t(s.block ? "blocked.blockName" : "blocked.unblockName", { name: iso(s.name) })}
      text={t(s.block ? "blocked.blockBody" : "blocked.unblockBody", { name: iso(s.name) })}
      action={t(s.block ? "blocked.block" : "blocked.unblock")}
      danger={s.block}
      onConfirm={() =>
        void (s.block ? block(session, [s.personId]) : unblock(session, s.personId)).then(
          () => toast(t(s.block ? "blocked.blocked" : "blocked.unblocked", { name: iso(s.name) })),
          (e: Error) => toast(e.message),
        )
      }
    />
  )
}

/** Long enough that a word isn't asked for letter by letter. */
const PAUSE = 250

/** People beyond those I know, from the server, once two letters are typed. */
const useFound = (query: string) => {
  const session = useSession()
  const [found, setFound] = useState<ReadonlyArray<PersonWithStatus>>([])
  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) return setFound([])
    let live = true
    const id = setTimeout(
      () =>
        void session.call("people.search", { query: q, limit: 20 }).then(
          (people) => live && setFound(people),
          () => {},
        ),
      PAUSE,
    )
    return () => {
      live = false
      clearTimeout(id)
    }
  }, [query, session])
  return found
}

/** Search, my contacts then other people, a tick for each, and one button for them all. */
export const PickPeople = ({ open, onClose, s }: Open<"PickPeople">) => {
  const session = useSession()
  const { store } = useSessionState()
  const toast = useToast()
  const offline = useOffline()
  const [query, setQuery] = useState("")
  const found = useFound(query)
  const [picked, setPicked] = useState<ReadonlyArray<PersonWithStatus>>([])
  const [busy, setBusy] = useState(false)
  const blocks = s.target === "block"
  const title = t(blocks ? "blocked.add" : s.target === "contact" ? "contacts.addPerson" : "privacy.addPeople")
  const items = useMemo(() => {
    const skip = new Set<string>(
      blocks
        ? store.blocked.map((p) => p.person.id)
        : s.target === "contact"
          ? store.contacts.map((p) => p.person.id)
          : s.key
            ? privacyRule(store, s.key)[s.target as "allow" | "deny"]
            : [],
    )
    const people = pickerPeople(store, query, found).filter(
      (p) => !skip.has(p.person.id) && !(s.target === "contact" && p.person.contact),
    )
    const group = (heading: string, list: ReadonlyArray<PersonWithStatus>) =>
      list.length ? [heading, ...list] : ([] as Array<string | PersonWithStatus>)
    return [
      ...group(
        t("picker.contacts"),
        people.filter((p) => isContact(store, p.person.id)),
      ),
      ...group(
        t("picker.others"),
        people.filter((p) => !isContact(store, p.person.id)),
      ),
    ]
  }, [store, query, found, s, blocks])
  const has = (p: PersonWithStatus) => picked.some((x) => x.person.id === p.person.id)
  const save = () => {
    if (busy || offline || picked.length === 0) return
    setBusy(true)
    const ids = picked.map((p) => p.person.id as string)
    const work =
      s.target === "contact"
        ? addContacts(session, ids)
        : blocks
          ? block(session, ids).then(() =>
              toast(
                picked.length === 1
                  ? t("blocked.blocked", { name: iso(shownName(picked[0]!.person)) })
                  : t("blocked.many", { count: picked.length }),
              ),
            )
          : s.key
            ? saveRule(
                session,
                s.key,
                withExceptions(privacyRule(store, s.key), s.target as "allow" | "deny", ids),
              ).then(markSaved)
            : Promise.resolve()
    void work.then(onClose, (e: Error) => toast(e.message)).finally(() => setBusy(false))
  }
  const count = picked.length
  return (
    <Sheet
      open={open}
      onCancel={onClose}
      label={title}
      title={title}
      className="md:max-w-110"
      foot={
        <Button variant={blocks ? "danger" : "main"} wide busy={busy} disabled={count === 0 || offline} onClick={save}>
          {count === 0
            ? t(blocks ? "blocked.block" : "common.add")
            : t(blocks ? "picker.block" : "picker.add", { count })}
        </Button>
      }
    >
      <div className="px-3 pt-1 pb-2">
        <SearchPill label={t("picker.search")} value={query} onChange={setQuery} data-autofocus="" />
      </div>
      {items.length === 0 ? (
        <Empty
          icon="search"
          title={t("picker.none")}
          {...(query.trim().length < 2 ? { text: t("picker.typeMore") } : {})}
        />
      ) : (
        // As tall as its rows, up to what a sheet has room for.
        <div className="flex flex-col" style={{ height: `min(52vh, ${items.length * 56}px)` }}>
          <UI.VirtualList
            items={items}
            itemKey={(x) => (typeof x === "string" ? x : x.person.id)}
            estimatedRowHeight={56}
            overscan={4}
            style={{ flex: 1 }}
            renderItem={(x) =>
              typeof x === "string" ? (
                <h3 className="m-0 px-4 pt-3 pb-1 text-meta font-semibold text-muted">{x}</h3>
              ) : (
                <Row
                  lead={<PersonAvatar person={x.person} size={36} />}
                  label={<bdi>{shownName(x.person)}</bdi>}
                  sub={<bdi dir="ltr">@{x.person.handle}</bdi>}
                  check={has(x)}
                  onToggle={(on) =>
                    setPicked((all) => (on ? [...all, x] : all.filter((y) => y.person.id !== x.person.id)))
                  }
                />
              )
            }
          />
        </div>
      )}
    </Sheet>
  )
}
