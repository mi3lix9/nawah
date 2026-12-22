// A phone tab's top bar (Chats, Feed, Contacts, Settings), the same on each: a big accent title with one action at its
// end (Telegram; on Android it floats beside the tab bar instead), then whatever sits under it (the pill search). Android pads it clear of the status bar; the web
// phone and iOS have none to clear.
import type { ReactNode } from "react"

export const TabHeader = ({
  title,
  menu,
  action,
  children,
}: {
  title: ReactNode
  /** Buttons before the action, on every platform (the Feed's search and ⋯). */
  menu?: ReactNode
  action?: ReactNode
  children?: ReactNode
}) => (
  <header
    className="flex shrink-0 flex-col gap-3 px-4 pt-2 pb-3"
    style={process.env.ONE_PLATFORM === "android" ? { paddingTop: "calc(env(safe-area-inset-top) + 8px)" } : undefined}
  >
    <div className="flex h-11 items-center gap-2">
      <h1 className="m-0 min-w-0 flex-1 truncate text-[28px] leading-9 font-bold tracking-[-0.02em] text-[var(--accent)]">
        {title}
      </h1>
      {menu}
      {/* Android: the action is the floating round button beside the tab bar (FloatingTabs). */}
      {process.env.ONE_PLATFORM === "android" ? null : action}
    </div>
    {children}
  </header>
)
