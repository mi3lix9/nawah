// Port of apps/web/src/features/conversation/members.ts (MembersPanel); shows only for a Room with ui.membersOpen. Placeholder until the feature agent fills it.
import { Placeholder } from "../../app/Placeholder.tsx"

export const MembersPanel = ({ conversationId }: { conversationId: string }) => (
  <aside className="flex w-72 shrink-0 max-md:hidden">
    <Placeholder name="MembersPanel" props={{ conversationId }} />
  </aside>
)
