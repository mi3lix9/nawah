// A page in the side pane: Threads, Pinned messages, who is in a Room. Back with one pane, a cross beside the chat.
import type { ReactNode } from "react"
import { back, closeSide, useInDetails } from "../../app/nav.ts"
import { useShell } from "../../app/shellContext.ts"
import { t } from "../../i18n.ts"
import { IconButton, KeepLive } from "../../ui/index.ts"

/** Its head alone, for a page with a list that scrolls by itself. */
export const SideHead = ({
  title,
  sub,
  end,
  closeLabel,
  onClose = back,
}: {
  title: string
  sub?: string | null | undefined
  end?: ReactNode
  closeLabel?: string
  onClose?: () => void
}) => {
  const { single } = useShell()
  // Under it are the chat's details, at any width: beside the chat Close is there too.
  const inDetails = useInDetails()
  const under = inDetails || single
  return (
    <header className="flex min-h-16 shrink-0 items-center gap-1 px-2">
      <IconButton
        label={under ? t("common.back") : (closeLabel ?? t("common.close"))}
        icon={under ? "back" : "close"}
        onClick={onClose}
      />
      <div className="flex min-w-0 flex-1 flex-col px-1">
        <h2 dir="auto" className="m-0 block truncate text-heading leading-tight font-bold">
          {title}
        </h2>
        {sub ? (
          <span dir="auto" className="block truncate text-meta text-muted">
            {sub}
          </span>
        ) : null}
      </div>
      {end}
      {inDetails && !single ? <IconButton label={t("common.close")} icon="close" onClick={closeSide} /> : null}
    </header>
  )
}

export const SidePage = ({
  title,
  sub,
  end,
  top,
  foot,
  onClose,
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
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SideHead title={title} sub={sub} end={end} {...(onClose ? { onClose } : {})} />
      {top ? <div className="flex shrink-0 flex-col gap-2 px-3 pb-2">{top}</div> : null}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
        <KeepLive />
        {children}
      </div>
      {foot ? <footer className="shrink-0 p-3">{foot}</footer> : null}
    </div>
  )
}
