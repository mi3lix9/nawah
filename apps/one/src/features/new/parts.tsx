// The window New Bot, the gallery, "Share as a template" and a template's update are drawn in: one size, a header with
// Back on a phone, and the page. The pages themselves use the parts of Bot settings.
import { useWindowSize } from "one"
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react"
import { openSheet } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSession, useSessionState } from "../../session/provider.tsx"
import { cn, Icon, IconButton, type IconName } from "../../ui/index.ts"
import { focusRing, rowClass, Tile, Words } from "../bot/settings/parts.tsx"

export const usePhone = () => useWindowSize().width < 768

/** Loads my Groups that aren't in the store yet, for a list of them; whether some are still on their way. */
export const useAllGroups = (): boolean => {
  const session = useSession()
  const { store } = useSessionState()
  const [done, setDone] = useState(false)
  useEffect(() => {
    const { home, groups } = session.getState().store
    const missing = home.flatMap((r) => (r.type === "group" && !groups[r.group.id] ? [r.group.id] : []))
    void Promise.all(
      missing.map((groupId) =>
        session.call("groups.get", { groupId }).then(
          (view) => session.update((s) => ({ ...s, groups: { ...s.groups, [view.group.id]: view } })),
          () => {},
        ),
      ),
    ).then(() => setDone(true))
  }, [session])
  return !done && store.home.some((r) => r.type === "group" && !store.groups[r.group.id])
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
  backLabel,
  place,
  children,
}: {
  title: string
  /** null: this is the first page. */
  back: (() => void) | null
  /** Where Back goes, on a wide screen. */
  backLabel: string
  /** The page, so each opens at its top. */
  place: string
  children: ReactNode
}) => {
  const phone = usePhone()
  return (
    <>
      <header className="flex h-[54px] shrink-0 items-center gap-2 border-b border-[var(--rule)] ps-5 pe-3 max-md:px-2">
        {phone && back ? (
          <IconButton icon="back" label={t("common.back")} className="max-md:h-11 max-md:w-11" onClick={back} />
        ) : null}
        <h2 className={cn("min-w-0 flex-1 truncate text-base font-semibold", phone && !back && "ps-3")}>{title}</h2>
        <IconButton
          icon="close"
          label={t("common.close")}
          className="max-md:h-11 max-md:w-11"
          onClick={() => openSheet(null)}
        />
      </header>
      <main
        key={place}
        data-page={place}
        className={cn("flex min-h-0 min-w-0 flex-1 flex-col", !phone && back && "[&>div:first-of-type]:pt-2")}
      >
        {!phone && back ? (
          <button
            type="button"
            className={cn(
              "mx-5 mt-4 flex items-center gap-1 self-start rounded-md py-1 text-[13px] text-[var(--accent)]",
              focusRing,
            )}
            onClick={back}
          >
            <Icon name="back" size={15} />
            {backLabel}
          </button>
        ) : null}
        {children}
      </main>
    </>
  )
}

/** A row that opens another page. */
export const NavRow = ({
  icon,
  title,
  sub,
  end,
  onClick,
}: {
  icon?: IconName
  title: ReactNode
  sub?: ReactNode
  end?: ReactNode
  onClick: () => void
}) => (
  <button
    type="button"
    className={cn(rowClass, focusRing, "min-h-[60px] transition-colors hover:bg-[var(--hover)]")}
    onClick={onClick}
  >
    {icon ? <Tile icon={icon} /> : null}
    <Words title={title} sub={sub} />
    {end}
    <Icon name="chevronRight" size={16} className="text-[var(--muted)] rtl:-scale-x-100" />
  </button>
)

/** A row that only says something. */
export const InfoRow = ({ icon, title, sub }: { icon: IconName; title: ReactNode; sub?: ReactNode }) => (
  <div className={cn(rowClass, "min-h-[60px]")}>
    <Tile icon={icon} />
    <Words title={title} sub={sub} />
  </div>
)

/** A labelled field; `error` is read out with it. */
export const Field = ({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) => (
  <label className="flex flex-col gap-1.5">
    <span className="text-sm font-semibold">{label}</span>
    {children}
    {hint ? <span className="text-[12.5px] text-[var(--muted)]">{hint}</span> : null}
  </label>
)
