// What a contact can be asked for: a chat, out of my Contacts (with Undo), into them.
import { dropContact, isContact, personById, setContact, shownName } from "@nawah/client"
import type { Person, PersonWithStatus } from "@nawah/contracts"
import { conversationHref, navigate } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { useToast } from "../../ui/index.ts"
import { toasts } from "../../ui/toasts.ts"

export const usePersonActions = () => {
  const session = useSession()
  const toast = useToast()
  return {
    message: (personId: string) =>
      session.call("chats.open", { personId: personId as never }).then(
        (c) => {
          openSheet(null)
          return void navigate(conversationHref(c.id))
        },
        (e: Error) => toast(e.message),
      ),
    /** Gone from the list at once; the server hears of it when Undo can't be pressed any more. */
    remove: (person: Person) => {
      const before = personById(session.getState().store, person.id)
      session.update((s) => dropContact(s, person.id))
      toasts.hold(t("con.removed", { name: iso(shownName(person)) }), t("con.undo"), {
        commit: () =>
          // Added again meanwhile: they stay.
          isContact(session.getState().store, person.id)
            ? undefined
            : session.call("contacts.remove", { personId: person.id }).catch((e: Error) => {
                if (before) session.update((s) => setContact(s, before))
                toast(e.message)
              }),
        undo: () => before && session.update((s) => setContact(s, before)),
      })
    },
    add: (p: PersonWithStatus) =>
      session.call("contacts.add", { personId: p.person.id }).then(
        (added) => {
          session.update((s) => setContact(s, added))
          toast(t("con.added", { name: iso(shownName(added.person)) }))
        },
        (e: Error) => toast(e.message),
      ),
  }
}
