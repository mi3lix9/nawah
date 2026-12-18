import { useParams } from "one"
import { ThreadScreen } from "../../src/features/thread/ThreadScreen.tsx"

// Native pushes a thread as its own screen (`openThread`); the web shows threads in the shell's side panel.
export default function ThreadRoute() {
  const rootId = useParams<{ rootId: string }>().rootId ?? ""
  return <ThreadScreen rootId={rootId} />
}
