// A page of cards on the glass the list has: a profile, my past Stories.
import type { ReactNode } from "react"
import { back } from "../../app/nav.ts"
import { useShell } from "../../app/shellContext.ts"
import { KeepLive, PageHeader } from "../../ui/index.ts"

export const PanePage = ({
  title,
  end,
  nested = false,
  children,
}: {
  title: string
  end?: ReactNode
  /** It opens from another page, not from the list: Back is there beside the list too. */
  nested?: boolean
  children: ReactNode
}) => {
  const { single } = useShell()
  return (
    <section aria-label={title} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader title={title} className="max-w-170" end={end} {...(single || nested ? { onBack: back } : {})} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <KeepLive />
        <div className="mx-auto flex w-full max-w-170 flex-col gap-2 px-3 pt-1 pb-10">{children}</div>
      </div>
    </section>
  )
}
