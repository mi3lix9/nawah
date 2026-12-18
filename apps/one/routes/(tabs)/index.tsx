import { EmptyPane } from "../../src/features/conversation/EmptyPane.tsx"
import { HomeList } from "../../src/features/shell/HomeList.tsx"

// "/": the web shows the list in the shell and an empty main pane; native's Chats tab is the list.
export default function Home() {
  return process.env.ONE_PLATFORM === "web" ? <EmptyPane /> : <HomeList rail={false} />
}
