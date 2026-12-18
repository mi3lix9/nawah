// The web has no thread route of its own (threads open in the shell's side panel); a /t/ link shows the panel.
import { ThreadPanel } from "./ThreadPanel.tsx"

export const ThreadScreen = ({ rootId }: { rootId: string }) => <ThreadPanel rootId={rootId} />
