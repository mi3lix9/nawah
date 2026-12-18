// Port of apps/web/src/features/thread/view.ts (ThreadPanel); a side panel on the web, the /t/[rootId] screen on native. Placeholder until the feature agent fills it.
import { Placeholder } from "../../app/Placeholder.tsx"

export const ThreadPanel = ({ rootId }: { rootId: string }) => (
  <aside data-pane="thread" className="flex w-[380px] shrink-0 max-md:w-full">
    <Placeholder name="ThreadPanel" props={{ rootId }} />
  </aside>
)
