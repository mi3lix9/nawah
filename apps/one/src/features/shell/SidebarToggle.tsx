// The one sidebar button (desktop web): in the chat list's header it closes the list; while the list is closed the
// same button sits at the start of the first header beside where the list was, and opens it again (⌘B either way).
import { createContext, useContext } from "react"
import { setUi, useUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { cn, Icon, Tooltip } from "../../ui/index.ts"

/** True where the closed list's button belongs: the Shell sets it on the first column beside the list. */
export const ReopenHere = createContext(false)

export const toggleSidebar = () => setUi((u) => ({ listOpen: !u.listOpen }))

/** `reopen`: only shown while the list is closed, and only in the column the Shell marks with `ReopenHere`. */
export const SidebarToggle = ({ reopen, className }: { reopen?: boolean; className?: string }) => {
  const open = useUi((u) => u.listOpen)
  const here = useContext(ReopenHere)
  if (reopen && (open || !here)) return null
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
