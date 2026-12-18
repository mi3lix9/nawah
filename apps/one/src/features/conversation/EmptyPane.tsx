// Port of EmptyPane (apps/web/src/features/conversation/view.ts): the main pane with no chat picked.
import { t } from "../../i18n.ts"
import { Icon } from "../../ui/index.ts"
import { SidebarToggle } from "../shell/SidebarToggle.tsx"

export const EmptyPane = () => (
  <div className="relative flex flex-1 flex-col items-center justify-center gap-2 text-center text-[var(--muted)]">
    <SidebarToggle reopen className="absolute top-3 start-3" />
    <Icon name="chat" size={40} />
    <p className="text-sm">{t("pickChat")}</p>
  </div>
)
