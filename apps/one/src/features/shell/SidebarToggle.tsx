// The sidebar button (desktop web), at the top of the chat list: closes the list to its rail of photos and opens it
// again (⌘B either way).
import { setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { cn, Icon, Tooltip } from "../../ui/index.ts"

export const toggleSidebar = () => setUi((u) => ({ listOpen: !u.listOpen }))

export const SidebarToggle = ({ className }: { className?: string }) => {
  const open = useUi((u) => u.listOpen)
  const label = open ? t("hideList") : t("showList")
  return (
    <Tooltip label={label} side="bottom">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        onClick={toggleSidebar}
        className={cn(
          "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[var(--ink-2)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)]",
          className,
        )}
      >
        <Icon name="sidebar" size={18} />
      </button>
    </Tooltip>
  )
}
