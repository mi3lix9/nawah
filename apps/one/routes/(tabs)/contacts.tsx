import { EmptyPane } from "../../src/features/conversation/EmptyPane.tsx"
import { isWorkspace } from "@nawah/client"
import { ContactsList } from "../../src/features/shell/ContactsList.tsx"
import { PeopleList } from "../../src/features/shell/PeopleList.tsx"
import { useSessionState } from "../../src/session/provider.tsx"

// "/contacts": the web shows the list (Contacts, or a workspace's People) in the shell's sidebar and an empty main
// pane; native's tab is the list.
export default function Contacts() {
  const { store } = useSessionState()
  if (process.env.ONE_PLATFORM === "web") return <EmptyPane />
  return isWorkspace(store) ? <PeopleList /> : <ContactsList />
}
