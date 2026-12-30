// The tabs at the bottom of the list, on every platform: Chats, Feed (once I subscribe to a channel, per Settings ›
// Feed), Contacts, Settings. A workspace has its company before them, and People for Contacts.
import { companyMark, feedTabShown, feedUnread, isWorkspace } from "@nawah/client"
import { Link } from "one"
import type { IconName } from "@nawah/ui/iconPaths"
import type { ReactNode } from "react"
import {
  type AppRoute,
  companyHref,
  contactsHref,
  feedHref,
  homeHref,
  settingsHref,
  settingsRoute,
  useAddress,
} from "../../app/nav.ts"
import type { InCompany } from "../../app/trail.ts"
import { useShell } from "../../app/shellContext.ts"
import { setUi } from "../../app/ui.ts"
import { t } from "../../i18n.ts"
import { useSessionState } from "../../session/provider.tsx"
import { haptic } from "../../motion/index.ts"
import { Badge, cn, Icon, press } from "../../ui/index.ts"
import { useMuteClock } from "./clock.ts"
import { CompanyLogo } from "./Company.tsx"
import { closeFind } from "./findState.ts"
import { listToTop } from "./listTop.ts"
import { Said } from "./Said.tsx"
import { chatsBadge } from "./requests.ts"
import { chatsTab, companyGroup, companyTab, peopleTab, type Tab } from "./tabs.ts"

/** Which tab the route is under: Chats (chats, Groups, channels opened there), Feed, Contacts, Settings (the policies too), or
 *  a workspace's company. */
export const tabOf = (route: AppRoute, company: InCompany): Tab =>
  company?.mine
    ? "company"
    : route._tag === "Contacts" || route._tag === "Person"
      ? "contacts"
      : route._tag === "Feed" || (route._tag === "Channel" && route.from === "feed")
        ? "feed"
        : settingsRoute(route) !== null || route._tag === "Policy"
          ? "settings"
          : "chats"

export const ROOTS: Readonly<Record<Tab, string>> = {
  company: companyHref,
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
  /** Someone mentions me there. */
  mention?: boolean
  /** The dot and "@" in words. */
  said?: string | null
  /** Only the icon, in the strip of a closed list. */
  stacked: boolean
  onPress: (e: { preventDefault: () => void }) => void
}) => (
  <Link href={o.href as never} asChild>
    <a
      href={o.href}
      aria-current={o.active ? "page" : undefined}
      onClick={(e) => {
        if (!o.active) haptic("select")
        o.onPress(e)
      }}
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
          shown={!!o.badge || o.mention === true}
          count={o.badge}
          mention={o.mention === true}
          most={99}
          label=""
          place="absolute -top-1.5 start-3.5"
          className="h-4.5 min-w-4.5 px-1 text-label"
        />
      </span>
      <span className={o.stacked ? "sr-only" : "w-full truncate text-center"}>{o.label}</span>
      {o.badge ? (
        <Said words={[t("list.unreadCount", { count: o.badge })]} />
      ) : o.said ? (
        <Said words={[o.said]} />
      ) : null}
    </a>
  </Link>
)

/** The tabs of this server, what is new in them (`badge`: a count to show, `news`: a dot, `mark`: the company's dot or
 *  "@"), and what a press on one does. One place for every platform's bar. */
export const useTabs = (tab: Tab) => {
  const { path, side } = useAddress()
  const { store } = useSessionState()
  const now = useMuteClock(store.home)
  const { stays, showTab } = useShell()
  const people = peopleTab(store)
  const tabs: ReadonlyArray<{
    id: Tab
    label: string
    icon: IconName
    badge?: number
    news?: number
    mark?: "mention" | "unread" | null
  }> = [
    ...(isWorkspace(store) ? [{ id: "company" as const, ...companyTab(store), mark: companyMark(store, now) }] : []),
    { id: "chats", ...chatsTab(), badge: chatsBadge(store, now) },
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
    return stays || (side === null && path === ROOTS[tab])
  }
  /** Another tab. True: its list stands beside the open conversation, which stays. */
  const show = (id: Tab) => {
    if (!showTab(id)) return false
    closeFind()
    return true
  }
  return { tabs, again, show }
}

/** How much of the list the bar covers: ours stands under it. (An iPhone's lies over it: TabBar.ios.tsx.) */
export const useTabsOver = (_shown: boolean): number => 0

/** `stacked`: icons over each other, in the strip of a closed list. */
export const TabBar = ({ tab, stacked = false }: { tab: Tab; stacked?: boolean }) => {
  const { tabs, again, show } = useTabs(tab)
  const { store } = useSessionState()
  return (
    <nav
      aria-label={t("main")}
      className={cn(
        "flex shrink-0 border-t border-glass-border max-md:pb-[env(safe-area-inset-bottom)]",
        stacked ? "py-1" : "px-2",
      )}
    >
      <div className={cn("flex min-w-0 flex-1", stacked ? "flex-col" : "h-bar")}>
        {tabs.map(({ id, icon, badge, news, mark, label }) => (
          <TabLink
            key={id}
            stacked={stacked}
            href={ROOTS[id]}
            label={label}
            active={tab === id}
            icon={
              id === "company" ? <CompanyLogo group={companyGroup(store)} size={22} /> : <Icon name={icon} size={22} />
            }
            {...(badge === undefined ? {} : { badge })}
            dot={(news ?? 0) > 0 || mark === "unread"}
            mention={mark === "mention"}
            said={mark ? t(mark === "mention" ? "common.mentionsYou" : "common.unread") : null}
            onPress={(e) => void ((tab === id ? again() : show(id)) && e.preventDefault())}
          />
        ))}
      </div>
    </nav>
  )
}
