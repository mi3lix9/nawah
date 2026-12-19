import { EmptyPane } from "../../src/features/conversation/EmptyPane.tsx"
import { ContactsList } from "../../src/features/shell/ContactsList.tsx"

// "/contacts": the web shows the Contacts list in the shell's sidebar and an empty main pane; native's Contacts tab
// is the list.
export default function Contacts() {
  return process.env.ONE_PLATFORM === "web" ? <EmptyPane /> : <ContactsList />
}
