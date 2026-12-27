// The same, in the side pane beside a chat or a profile (`?side=media`).
import { t } from "../../i18n.ts"
import { SideHead } from "../conversation/SidePage.tsx"
import { SharedMedia } from "./SharedMedia.tsx"

export const SharedMediaPage = ({ conversationId }: { conversationId: string }) => (
  <section aria-label={t("media.shared")} className="flex min-h-0 min-w-0 flex-1 flex-col">
    <SideHead title={t("media.shared")} />
    <SharedMedia conversationId={conversationId} />
  </section>
)
