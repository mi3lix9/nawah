// Contacts (web ContactsPage): search, Add contact, and my Contacts by the name I gave them, with rename and remove.
import { shownName } from "@nawah/client"
import { router } from "expo-router"
import { Fragment, useEffect, useState } from "react"
import { useSession, useSessionState } from "../../bridge/provider.tsx"
import { confirm } from "../../components/confirm.tsx"
import { toast, toastError } from "../../components/toast.tsx"
import { loadContactsList, removeContact } from "../../features/privacy/actions.ts"
import { Empty, IconAction, PersonRow, SearchPill } from "../../features/privacy/ui.tsx"
import { Divider, Group, Page, Row } from "../../features/settings/ui.tsx"
import { t } from "../../i18n/index.ts"

export default function ContactsPage() {
  const session = useSession()
  const { store } = useSessionState()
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
  return (
    <Page>
      <SearchPill label={t("contacts.search")} value={query} onChange={setQuery} />
      <Group {...(all.length > 0 ? { title: t("contacts.count", { count: all.length }) } : {})}>
        <Row
          icon="userPlus"
          accent
          chevron={false}
          label={t("contacts.addPerson")}
          onPress={() => router.push({ pathname: "/pick-people", params: { target: "contact" } })}
        />
        <Divider />
        {shown.length === 0 ? (
          <Empty
            title={t(all.length === 0 ? "contacts.none" : "contacts.noMatch")}
            {...(all.length === 0 ? { sub: t("contacts.noneHint") } : {})}
          />
        ) : (
          shown.map((p, i) => {
            const name = shownName(p.person)
            return (
              <Fragment key={p.person.id}>
                {i > 0 ? <Divider /> : null}
                <PersonRow
                  p={p}
                  trailing={
                    <>
                      <IconAction
                        icon="edit"
                        label={t("contacts.rename", { name })}
                        onPress={() => router.push(`/edit-contact/${p.person.id}`)}
                      />
                      <IconAction
                        icon="trash"
                        danger
                        label={`${t("contacts.remove")}: ${name}`}
                        onPress={() =>
                          confirm({
                            title: t("contacts.removeName", { name }),
                            body: t("contacts.removeBody"),
                            action: t("contacts.remove"),
                            onConfirm: () =>
                              void removeContact(session, p.person.id).then(
                                () => toast(t("contacts.removed", { name })),
                                toastError,
                              ),
                          })
                        }
                      />
                    </>
                  }
                />
              </Fragment>
            )
          })
        )}
      </Group>
    </Page>
  )
}
