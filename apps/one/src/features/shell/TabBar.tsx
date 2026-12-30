// The tabs at the bottom of the list, on every platform: Chats, Feed (once I subscribe to a channel, per Settings ›
// Feed), Contacts, Settings; a company server: Home, People, Settings.
import { feedTabShown, feedUnread, type Store } from "@nawah/client"
import { Link } from "one"
import type { IconName } from "@nawah/ui/iconPaths"
import type { ReactNode } from "react"
import {
  type AppRoute,
  contactsHref,
  feedHref,
  homeHref,
  settingsHref,
  settingsRoute,
  useAddress,
} from "../../app/nav.ts"
import { setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { haptic } from "../../motion/index.ts"
import { Badge, cn, Icon, press } from "../../ui/index.ts"
import { useMuteClock } from "./clock.ts"
import { closeFind } from "./findState.ts"
import { listToTop } from "./listTop.ts"
import { Said } from "./Said.tsx"
import { chatsBadge } from "./requests.ts"
import { homeTab, peopleTab, type Tab } from "./tabs.ts"

/** Which tab the route is under: Chats (chats, Groups, channels opened there), Feed, Contacts or Settings. */
export const tabOf = (route: AppRoute): Tab =>
  route._tag === "Contacts" || route._tag === "Person"
    ? "contacts"
    : route._tag === "Feed" || (route._tag === "Channel" && route.from === "feed")
      ? "feed"
      : settingsRoute(route) !== null || route._tag === "Policy"
        ? "settings"
        : "chats"

/** What the list pane is called while that tab is open. */
export const tabLabel = (tab: Tab, store: Store) =>
  tab === "contacts"
    ? peopleTab(store).label
    : tab === "settings"
      ? t("tabs.settings")
      : tab === "feed"
        ? t("feed.title")
        : homeTab(store).label

export const ROOTS: Readonly<Record<Tab, string>> = {
  chats: homeHref,
  feed: feedHref,
  contacts: contactsHref,
  settings: settingsHref(),
}

const TabLink = (o: {
  href: string
  label: string
  active: boolean
  icon: ReactNode
  badge?: number
  /** Something new, without a count (the Feed). */
  dot?: boolean
  /** Only the icon, in the strip of a closed list. */
  stacked: boolean
  onAgain: (e: { preventDefault: () => void }) => void
}) => (
  <Link href={o.href as never} asChild>
    <a
      href={o.href}
      aria-current={o.active ? "page" : undefined}
      onClick={o.active ? o.onAgain : () => haptic("select")}
      className={cn(
        "flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-control text-label",
        press,
        o.stacked && "min-h-hit",
        o.active ? "font-bold text-accent-text" : "font-medium text-muted hover:text-ink",
      )}
    >
      <span aria-hidden="true" className="relative flex h-6 items-center justify-center">
        {o.icon}
        <Badge
          shown={o.dot === true && !o.badge}
          dot
          label=""
          place="absolute -top-0.5 -end-1.5"
          className="ring-2 ring-bg"
        />
        <Badge
          shown={!!o.badge}
          count={o.badge}
          most={99}
          label=""
          place="absolute -top-1.5 start-3.5"
          className="h-4.5 min-w-4.5 px-1 text-label"
        />
      </span>
      <span className={o.stacked ? "sr-only" : "w-full truncate text-center"}>{o.label}</span>
      {o.badge ? <Said words={[t("list.unreadCount", { count: o.badge })]} /> : null}
    </a>
  </Link>
)

/** The tabs of this server, what is new in them (`badge`: a count to show, `news`: a dot), and what a press on one does. One place for every platform's bar. */
export const useTabs = (tab: Tab) => {
  const { path, side } = useAddress()
  const { store } = useSessionState()
  const now = useMuteClock(store.home)
  const home = homeTab(store)
  const people = peopleTab(store)
  const tabs: ReadonlyArray<{ id: Tab; label: string; icon: IconName; badge?: number; news?: number }> = [
    { id: "chats", ...home, badge: chatsBadge(store, now) },
    ...(feedTabShown(store)
      ? [
          {
            id: "feed" as const,
            label: t("feed.title"),
            icon: "megaphone" as const,
            news: feedUnread(store, null, now),
          },
        ]
      : []),
    { id: "contacts", ...people },
    { id: "settings", label: t("tabs.settings"), icon: "gear" },
  ]
  /** The open tab again: its list goes to the top, and what is open over it closes. True: it was at its root already. */
  const again = () => {
    if (tab === "feed") setUi((u) => ({ feedTap: u.feedTap + 1 }))
    else listToTop(tab)
    closeFind()
    return side === null && path === ROOTS[tab]
  }
  return { tabs, again }
}

/** How much of the list the bar covers: ours stands under it. (An iPhone's lies over it: TabBar.ios.tsx.) */
export const useTabsOver = (_shown: boolean): number => 0

/** `stacked`: icons over each other, in the strip of a closed list. */
export const TabBar = ({ tab, stacked = false }: { tab: Tab; stacked?: boolean }) => {
  const { tabs, again } = useTabs(tab)
  return (
    <nav
      aria-label={t("main")}
      className={cn(
        "flex shrink-0 border-t border-glass-border max-md:pb-[env(safe-area-inset-bottom)]",
        stacked ? "py-1" : "px-2",
      )}
    >
      <div className={cn("flex min-w-0 flex-1", stacked ? "flex-col" : "h-bar")}>
        {tabs.map(({ id, icon, badge, news, label }) => (
          <TabLink
            key={id}
            stacked={stacked}
            href={ROOTS[id]}
            label={label}
            active={tab === id}
            icon={<Icon name={icon} size={22} />}
            {...(badge === undefined ? {} : { badge })}
            dot={(news ?? 0) > 0}
            onAgain={(e) => void (again() && e.preventDefault())}
          />
        ))}
      </div>
    </nav>
  )
}
