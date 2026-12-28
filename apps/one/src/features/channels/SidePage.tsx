// A page of the side pane: its title, Back to the page before it, and Close beside the conversation.
import type { ReactNode } from "react"
import { back, closeSide } from "../../app/nav.ts"
import { useShell } from "../../app/shellContext.ts"
import { t } from "../../i18n.ts"
import { IconButton, KeepLive } from "../../ui/index.ts"

/** `deep`: it opened from another page of this pane. */
export const SideHead = ({ title, deep = false }: { title: string; deep?: boolean }) => {
  const { single } = useShell()
  const close = <IconButton label={t("common.close")} icon="close" className="text-ink" onClick={closeSide} />
  return (
    <header className="flex min-h-15 shrink-0 items-center gap-1 px-2">
      {single || deep ? <IconButton label={t("common.back")} icon="back" className="text-ink" onClick={back} /> : close}
      <h1 className="m-0 min-w-0 flex-1 px-1 text-heading leading-tight font-bold wrap-anywhere">{title}</h1>
      {!single && deep ? close : null}
    </header>
  )
}

export const SidePage = ({
  title,
  deep = false,
  foot,
  children,
}: {
  title: string
  deep?: boolean
  /** Its main button; it stays in view. */
  foot?: ReactNode
  children: ReactNode
}) => {
  return (
    <section aria-label={title} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <SideHead title={title} deep={deep} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <KeepLive />
        <div className="mx-auto flex w-full max-w-column flex-col gap-2 px-3 pb-6">{children}</div>
      </div>
      {foot ? <div className="mx-auto w-full max-w-column shrink-0 p-3">{foot}</div> : null}
    </section>
  )
}

export const Lead = ({ children }: { children: ReactNode }) => (
  <p className="m-0 px-3 py-1 text-sub wrap-anywhere text-ink-2">{children}</p>
)
