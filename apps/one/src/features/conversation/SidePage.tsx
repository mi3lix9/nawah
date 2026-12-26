// A page in the side pane: Threads, Pinned messages, who is in a Room. Back with one pane, a cross beside the chat.
import type { ReactNode } from "react"
import { back } from "../../app/nav.ts"
import { useShell } from "../../app/shellContext.ts"
import { t } from "../../i18n.ts"
import { IconButton, KeepLive } from "../../ui/index.ts"

export const SidePage = ({
  title,
  sub,
  end,
  top,
  foot,
  onClose = back,
  children,
}: {
  title: string
  sub?: string | null | undefined
  end?: ReactNode
  /** Under the name, above what scrolls. */
  top?: ReactNode
  foot?: ReactNode
  onClose?: () => void
  children: ReactNode
}) => {
  const { single } = useShell()
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex min-h-16 shrink-0 items-center gap-1 px-2">
        <IconButton
          label={t(single ? "common.back" : "common.close")}
          icon={single ? "back" : "close"}
          onClick={onClose}
        />
        <div className="flex min-w-0 flex-1 flex-col px-1">
          <h2 dir="auto" className="m-0 truncate text-title leading-tight font-bold">
            {title}
          </h2>
          {sub ? (
            <span dir="auto" className="truncate text-meta text-muted">
              {sub}
            </span>
          ) : null}
        </div>
        {end}
      </header>
      {top ? <div className="flex shrink-0 flex-col gap-2 px-3 pb-2">{top}</div> : null}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
        <KeepLive />
        {children}
      </div>
      {foot ? <footer className="shrink-0 p-3">{foot}</footer> : null}
    </div>
  )
}
