import { EmptyPane } from "../../src/features/conversation/EmptyPane.tsx"
import { isWorkspace } from "@nawah/client"
import { useMobile } from "../../src/app/mobile.ts"
import { openConversationId } from "../../src/app/nav.ts"
import { ConversationPane } from "../../src/features/conversation/ConversationPane.tsx"
import { HomeList } from "../../src/features/shell/HomeList.tsx"
import { WorkspaceList } from "../../src/features/shell/WorkspaceList.tsx"
import { useSessionState } from "../../src/session/provider.tsx"

// "/": the web shows the list in the shell and an empty main pane, or a workspace's last room; native's first tab is
// the list.
export default function Home() {
  const { store } = useSessionState()
  const open = openConversationId({ _tag: "Home" }, store, useMobile())
  if (process.env.ONE_PLATFORM !== "web") return isWorkspace(store) ? <WorkspaceList /> : <HomeList />
  return open ? <ConversationPane key={open} conversationId={open} /> : <EmptyPane />
}
