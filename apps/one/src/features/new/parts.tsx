// The window New Bot, the gallery, "Share as a template" and a template's update are drawn in: one size, a header with
// Back on a phone, and the page. The pages themselves use the parts of Bot settings.
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { Icon, type IconName } from "../../ui/index.ts"
import { BarTitle, rowClass, WindowBar, Words } from "../bot/settings/parts.tsx"

/** Loads my Groups that aren't in the store yet, for a list of them; whether some are still on their way. */
export const useAllGroups = () => {
  const session = useSession()
  const { store } = useSessionState()
  const [done, setDone] = useState(false)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    let live = true
    setDone(false)
    const { home, groups } = session.getState().store
    const missing = home.flatMap((r) => (r.type === "group" && !groups[r.group.id] ? [r.group.id] : []))
    void Promise.all(
      missing.map((groupId) =>
        session.call("groups.get", { groupId }).then(
          (view) => session.update((s) => ({ ...s, groups: { ...s.groups, [view.group.id]: view } })),
          () => {},
        ),
      ),
    ).then(() => live && setDone(true))
    return () => {
      live = false
    }
  }, [session, tries])
  const lacking = store.home.some((r) => r.type === "group" && !store.groups[r.group.id])
  return { loading: lacking && !done, failed: lacking && done, retry: () => setTries((n) => n + 1) }
}

/** The heading that takes the focus when another page (`place`) opens in the window. */
export const usePageFocus = (place: string): RefObject<HTMLHeadingElement | null> => {
  const ref = useRef<HTMLHeadingElement | null>(null)
  const before = useRef(place)
  useEffect(() => {
    if (before.current !== place) ref.current?.focus?.({ preventScroll: true })
    before.current = place
  }, [place])
  return ref
}

export const Window = ({
  title,
  back,
  place,
  end,
  children,
}: {
  title: string
  /** null: this is the first page. */
  back: (() => void) | null
  /** The page, so each opens at its top. */
  place: string
  /** In the bar, before Close. */
  end?: ReactNode
  children: ReactNode
}) => (
  <>
    <WindowBar title={title} back={back} end={end} />
    <main key={place} data-page={place} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <BarTitle.Provider value={title}>{children}</BarTitle.Provider>
    </main>
  </>
)

/** A row that only says something. */
export const InfoRow = ({ icon, title, sub }: { icon: IconName; title: ReactNode; sub?: ReactNode }) => (
  <div className={rowClass}>
    <Icon name={icon} size={22} className="text-ink-2" />
    <Words title={title} sub={sub} />
  </div>
)
