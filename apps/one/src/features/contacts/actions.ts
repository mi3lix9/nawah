// What a contact can be asked for: a chat, out of my Contacts (with Undo), into them.
import { shownName } from "@nawah/client"
import type { Person, PersonWithStatus } from "@nawah/contracts"
import { conversationHref, navigate } from "../../app/nav.ts"
import { openSheet } from "../../app/ui.ts"
import { iso, t } from "../../i18n.ts"
import { useSession } from "../../session/provider.tsx"
import { useToast } from "../../ui/index.ts"
import { addContact, takeOut } from "../privacy/actions.ts"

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
    remove: (person: Person) => takeOut(session, person),
    add: (p: PersonWithStatus) =>
      addContact(session, p.person.id).then(
        (added) => toast(t("con.added", { name: iso(shownName(added.person)) })),
        (e: Error) => toast(e.message),
      ),
  }
}
